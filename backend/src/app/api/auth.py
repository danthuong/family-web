from datetime import timedelta

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import select, update

from app.api.deps import DB, Session, client_ip
from app.core.config import get_settings
from app.core.security import (
    hash_password,
    hash_token,
    new_token,
    password_problem,
    verify_password,
)
from app.db.base import utcnow
from app.models import AuthToken, User
from app.models.enums import TokenPurpose, UserStatus
from app.schemas.auth import (
    ChangePasswordIn,
    ClaimIn,
    EmailIn,
    LoginIn,
    MeOut,
    MessageOut,
    RegisterIn,
    ResetPasswordIn,
    TokenIn,
)
from app.services import rate_limit
from app.services.audit import audit
from app.services.jobs import enqueue_email
from app.services.notify import on_email_verified
from app.services.sessions import create_session, revoke_all

router = APIRouter(prefix="/auth", tags=["auth"])

HOUR = 3600
GENERIC_LOGIN_ERROR = (
    "Email hoặc mật khẩu không đúng. Nếu nhập sai nhiều lần, tài khoản sẽ bị tạm khoá — "
    "hãy kiểm tra email của bạn."
)
INVALID_LINK = "Link không hợp lệ hoặc đã hết hạn."


def to_me(user: User) -> MeOut:
    return MeOut(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
        status=user.status,
        email_verified=user.email_verified_at is not None,
        is_member=user.is_member,
        person_id=user.person_id,
        claim_note=user.claim_note,
        totp_enabled=user.totp_enabled_at is not None,
    )


def _weak_password(problem: str | None) -> None:
    if problem:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=problem)


async def _issue_token(db: DB, user: User, purpose: TokenPurpose, ttl: timedelta) -> str:
    # Mỗi lúc chỉ một token còn hiệu lực cho mỗi mục đích.
    await db.execute(
        update(AuthToken)
        .where(AuthToken.user_id == user.id, AuthToken.purpose == purpose)
        .where(AuthToken.used_at.is_(None))
        .values(used_at=utcnow())
    )
    raw, token_hash = new_token()
    db.add(
        AuthToken(
            user_id=user.id, purpose=purpose, token_hash=token_hash, expires_at=utcnow() + ttl
        )
    )
    return raw


async def _consume_token(db: DB, raw: str, purpose: TokenPurpose) -> User:
    token = (
        await db.execute(
            select(AuthToken)
            .where(AuthToken.token_hash == hash_token(raw), AuthToken.purpose == purpose)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if token is None or token.used_at is not None or token.expires_at <= utcnow():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=INVALID_LINK)
    token.used_at = utcnow()
    user = await db.get(User, token.user_id)
    if user is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=INVALID_LINK)
    return user


def _set_session_cookie(response: Response, raw: str) -> None:
    settings = get_settings()
    response.set_cookie(
        settings.session_cookie_name,
        raw,
        max_age=settings.session_absolute_days * 86400,
        httponly=True,
        secure=settings.is_prod,
        samesite="lax",
        path="/",
    )


@router.post("/register", status_code=status.HTTP_202_ACCEPTED)
async def register(body: RegisterIn, request: Request, db: DB) -> MessageOut:
    """Luôn trả cùng một thông báo, dù email đã tồn tại hay chưa (chống dò email)."""
    settings = get_settings()
    ip = client_ip(request)
    await rate_limit.enforce(db, f"register:ip:{ip}", limit=5, window_seconds=HOUR)
    _weak_password(password_problem(body.password, email=body.email, full_name=body.full_name))

    password_hash = hash_password(body.password)  # luôn băm → thời gian phản hồi như nhau
    existing = (await db.execute(select(User).where(User.email == body.email))).scalar_one_or_none()
    if existing is not None:
        enqueue_email(db, existing.email, "already_registered", full_name=existing.full_name)
    else:
        user = User(
            email=body.email,
            password_hash=password_hash,
            full_name=body.full_name,
            password_changed_at=utcnow(),
        )
        db.add(user)
        await db.flush()
        raw = await _issue_token(
            db, user, TokenPurpose.VERIFY_EMAIL, timedelta(hours=settings.verify_email_ttl_hours)
        )
        enqueue_email(
            db,
            user.email,
            "verify_email",
            full_name=user.full_name,
            token=raw,
            ttl_hours=settings.verify_email_ttl_hours,
        )
        audit(db, action="user.register", entity="user", entity_id=user.id, actor_id=user.id, ip=ip)
    await db.commit()
    return MessageOut(
        message="Nếu email hợp lệ, bạn sẽ nhận được thư hướng dẫn trong vài phút. "
        "Hãy kiểm tra cả hộp thư rác."
    )


@router.post("/verify-email")
async def verify_email(body: TokenIn, request: Request, db: DB) -> MessageOut:
    await rate_limit.enforce(db, f"token:ip:{client_ip(request)}", limit=20, window_seconds=HOUR)
    user = await _consume_token(db, body.token, TokenPurpose.VERIFY_EMAIL)
    if user.email_verified_at is None:
        user.email_verified_at = utcnow()
        audit(
            db,
            action="user.verify_email",
            entity="user",
            entity_id=user.id,
            actor_id=user.id,
            ip=client_ip(request),
        )
        await on_email_verified(db, user)
    await db.commit()
    return MessageOut(message="Email đã được xác thực. Tài khoản đang chờ ban quản trị duyệt.")


@router.post("/resend-verification", status_code=status.HTTP_202_ACCEPTED)
async def resend_verification(auth: Session, db: DB) -> MessageOut:
    settings = get_settings()
    user = auth.user
    await rate_limit.enforce(db, f"resend:user:{user.id}", limit=3, window_seconds=HOUR)
    if user.email_verified_at is None:
        raw = await _issue_token(
            db, user, TokenPurpose.VERIFY_EMAIL, timedelta(hours=settings.verify_email_ttl_hours)
        )
        enqueue_email(
            db,
            user.email,
            "verify_email",
            full_name=user.full_name,
            token=raw,
            ttl_hours=settings.verify_email_ttl_hours,
        )
        await db.commit()
    return MessageOut(message="Đã gửi lại email xác thực.")


@router.post("/login")
async def login(body: LoginIn, request: Request, response: Response, db: DB) -> MeOut:
    settings = get_settings()
    ip = client_ip(request)
    await rate_limit.enforce(db, f"login:ip:{ip}", limit=20, window_seconds=15 * 60)

    user = (
        await db.execute(select(User).where(User.email == body.email.lower()).with_for_update())
    ).scalar_one_or_none()
    now = utcnow()

    if user is None or (user.locked_until is not None and user.locked_until > now):
        verify_password(body.password, None)  # giữ thời gian phản hồi như nhau
        await db.rollback()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail=GENERIC_LOGIN_ERROR)

    ok, new_hash = verify_password(body.password, user.password_hash)
    if not ok:
        user.failed_login_count += 1
        audit(db, action="auth.login_failed", entity="user", entity_id=user.id, ip=ip)
        if user.failed_login_count >= settings.login_max_failures:
            user.lock_count += 1
            minutes = min(
                settings.login_lock_base_minutes * 2 ** (user.lock_count - 1),
                settings.login_lock_max_hours * 60,
            )
            user.locked_until = now + timedelta(minutes=minutes)
            user.failed_login_count = 0
            audit(
                db,
                action="auth.account_locked",
                entity="user",
                entity_id=user.id,
                ip=ip,
                after={"minutes": minutes},
            )
            enqueue_email(
                db, user.email, "account_locked", full_name=user.full_name, minutes=minutes
            )
        await db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail=GENERIC_LOGIN_ERROR)

    if user.status in (UserStatus.SUSPENDED, UserStatus.REJECTED):
        await db.rollback()
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Tài khoản đã bị vô hiệu hoá. Hãy liên hệ ban quản trị.",
        )

    if new_hash:
        user.password_hash = new_hash
    user.failed_login_count = 0
    user.lock_count = 0
    user.locked_until = None
    user.last_login_at = now
    raw = await create_session(db, user, ip=ip, user_agent=request.headers.get("user-agent"))
    audit(db, action="auth.login", entity="user", entity_id=user.id, actor_id=user.id, ip=ip)
    await db.commit()
    _set_session_cookie(response, raw)
    return to_me(user)


@router.post("/logout")
async def logout(auth: Session, response: Response, db: DB) -> MessageOut:
    await db.delete(auth.session)
    await db.commit()
    settings = get_settings()
    response.delete_cookie(
        settings.session_cookie_name,
        path="/",
        secure=settings.is_prod,
        httponly=True,
        samesite="lax",
    )
    return MessageOut(message="Đã đăng xuất.")


@router.get("/me")
async def me(auth: Session) -> MeOut:
    return to_me(auth.user)


@router.post("/claim")
async def claim(body: ClaimIn, auth: Session, db: DB) -> MeOut:
    """Tài khoản chờ duyệt khai 'tôi là ai' để admin xác minh."""
    user = auth.user
    if user.status != UserStatus.PENDING:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Tài khoản không ở trạng thái chờ.")
    user.claim_note = body.claim_note
    await db.commit()
    return to_me(user)


@router.post("/forgot-password", status_code=status.HTTP_202_ACCEPTED)
async def forgot_password(body: EmailIn, request: Request, db: DB) -> MessageOut:
    settings = get_settings()
    ip = client_ip(request)
    email = body.email.lower()
    await rate_limit.enforce(db, f"forgot:ip:{ip}", limit=5, window_seconds=HOUR)
    await rate_limit.enforce(db, f"forgot:email:{email}", limit=3, window_seconds=HOUR)

    user = (await db.execute(select(User).where(User.email == email))).scalar_one_or_none()
    if user is not None and user.status not in (UserStatus.SUSPENDED, UserStatus.REJECTED):
        raw = await _issue_token(
            db,
            user,
            TokenPurpose.RESET_PASSWORD,
            timedelta(minutes=settings.reset_password_ttl_minutes),
        )
        enqueue_email(
            db,
            user.email,
            "reset_password",
            full_name=user.full_name,
            token=raw,
            ttl_minutes=settings.reset_password_ttl_minutes,
        )
        audit(db, action="auth.reset_requested", entity="user", entity_id=user.id, ip=ip)
        await db.commit()
    return MessageOut(
        message="Nếu email có tài khoản, bạn sẽ nhận được link đặt lại mật khẩu trong vài phút."
    )


@router.post("/reset-password")
async def reset_password(body: ResetPasswordIn, request: Request, db: DB) -> MessageOut:
    ip = client_ip(request)
    await rate_limit.enforce(db, f"token:ip:{ip}", limit=20, window_seconds=HOUR)
    user = await _consume_token(db, body.token, TokenPurpose.RESET_PASSWORD)
    _weak_password(password_problem(body.password, email=user.email, full_name=user.full_name))

    now = utcnow()
    user.password_hash = hash_password(body.password)
    user.password_changed_at = now
    user.failed_login_count = 0
    user.lock_count = 0
    user.locked_until = None
    if user.email_verified_at is None:
        user.email_verified_at = now  # nhận được link qua email = đã chứng minh sở hữu email
        await on_email_verified(db, user)
    await revoke_all(db, user.id)
    enqueue_email(db, user.email, "password_changed", full_name=user.full_name)
    audit(
        db, action="auth.password_reset", entity="user", entity_id=user.id, actor_id=user.id, ip=ip
    )
    await db.commit()
    return MessageOut(message="Đã đặt mật khẩu mới. Hãy đăng nhập lại.")


@router.post("/change-password")
async def change_password(
    body: ChangePasswordIn, request: Request, auth: Session, db: DB
) -> MessageOut:
    user = auth.user
    await rate_limit.enforce(db, f"change_pw:user:{user.id}", limit=5, window_seconds=HOUR)
    ok, _ = verify_password(body.current_password, user.password_hash)
    if not ok:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Mật khẩu hiện tại không đúng.")
    _weak_password(password_problem(body.new_password, email=user.email, full_name=user.full_name))
    user.password_hash = hash_password(body.new_password)
    user.password_changed_at = utcnow()
    await revoke_all(db, user.id, except_id=auth.session.id)
    enqueue_email(db, user.email, "password_changed", full_name=user.full_name)
    audit(
        db,
        action="auth.password_changed",
        entity="user",
        entity_id=user.id,
        actor_id=user.id,
        ip=client_ip(request),
    )
    await db.commit()
    return MessageOut(message="Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.")
