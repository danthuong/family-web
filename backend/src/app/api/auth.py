from datetime import timedelta

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import select, update

from app.api.deps import DB, Session, client_ip
from app.core.config import get_settings
from app.core.security import (
    hash_password_async,
    hash_token,
    new_token,
    password_problem,
    verify_password_async,
)
from app.db.base import utcnow
from app.models import AuthToken, User
from app.models.enums import TokenPurpose, UserRole, UserStatus
from app.schemas.auth import (
    AcceptInviteIn,
    ChangePasswordIn,
    ClaimIn,
    CodeIn,
    EmailIn,
    LoginIn,
    LoginMfaIn,
    MeOut,
    MessageOut,
    MfaRequiredOut,
    PasswordCodeIn,
    PasswordIn,
    RecoveryCodesOut,
    RegisterIn,
    ResetPasswordIn,
    TokenIn,
    TotpSetupOut,
)
from app.services import rate_limit, totp, turnstile
from app.services.audit import audit
from app.services.jobs import enqueue_email
from app.services.notify import on_email_verified
from app.services.sessions import create_session, max_age, revoke_all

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


def _set_session_cookie(response: Response, raw: str, user: User) -> None:
    settings = get_settings()
    response.set_cookie(
        settings.session_cookie_name,
        raw,
        max_age=int(max_age(user).total_seconds()),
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
    await turnstile.check(request, ip)
    _weak_password(password_problem(body.password, email=body.email, full_name=body.full_name))

    # Luôn băm → thời gian phản hồi như nhau.
    password_hash = await hash_password_async(body.password)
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
async def login(
    body: LoginIn, request: Request, response: Response, db: DB
) -> MeOut | MfaRequiredOut:
    settings = get_settings()
    ip = client_ip(request)
    await rate_limit.enforce(db, f"login:ip:{ip}", limit=20, window_seconds=15 * 60)
    await turnstile.check(request, ip)

    # Bước 1: đọc hash rồi trả kết nối database, vì kiểm tra mật khẩu có thể phải xếp hàng.
    found = (
        await db.execute(
            select(User.id, User.password_hash).where(User.email == body.email.lower())
        )
    ).one_or_none()
    await db.commit()
    checked_hash = found.password_hash if found else None
    # Không có tài khoản thì vẫn kiểm tra với hash giả → thời gian phản hồi như nhau.
    ok, new_hash = await verify_password_async(body.password, checked_hash)

    # Bước 2: khoá dòng rồi mới xét kết quả. Nhiều lượt đoán song song vẫn được đếm lần lượt, và
    # lượt đoán đúng tới sau khi tài khoản đã bị khoá cũng không vào được.
    user = await db.get(User, found.id, with_for_update=True) if found else None
    now = utcnow()
    if (
        user is None
        or (user.locked_until is not None and user.locked_until > now)
        or user.password_hash != checked_hash  # mật khẩu vừa được đổi trong lúc kiểm tra
    ):
        await db.rollback()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail=GENERIC_LOGIN_ERROR)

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

    if user.totp_enabled_at is not None:
        # Bước 2: chưa tạo phiên, chỉ phát một token ngắn hạn để nhập mã 6 số.
        mfa_token = await _issue_token(db, user, TokenPurpose.MFA_LOGIN, timedelta(minutes=5))
        await db.commit()
        return MfaRequiredOut(mfa_token=mfa_token)

    return await _finish_login(db, request, response, user, ip)


async def _finish_login(
    db: DB, request: Request, response: Response, user: User, ip: str | None, via: str = "password"
) -> MeOut:
    user.last_login_at = utcnow()
    raw = await create_session(db, user, ip=ip, user_agent=request.headers.get("user-agent"))
    audit(
        db,
        action="auth.login",
        entity="user",
        entity_id=user.id,
        actor_id=user.id,
        ip=ip,
        after={"via": via} if via != "password" else None,
    )
    await db.commit()
    _set_session_cookie(response, raw, user)
    return to_me(user)


@router.post("/login/mfa")
async def login_mfa(body: LoginMfaIn, request: Request, response: Response, db: DB) -> MeOut:
    ip = client_ip(request)
    await rate_limit.enforce(db, f"mfa:ip:{ip}", limit=30, window_seconds=15 * 60)
    token = (
        await db.execute(
            select(AuthToken)
            .where(
                AuthToken.token_hash == hash_token(body.mfa_token),
                AuthToken.purpose == TokenPurpose.MFA_LOGIN,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    expired = HTTPException(
        status.HTTP_400_BAD_REQUEST, detail="Phiên đăng nhập đã hết hạn. Hãy nhập lại mật khẩu."
    )
    if token is None or token.used_at is not None or token.expires_at <= utcnow():
        raise expired
    # Tối đa 5 lần thử cho mỗi lượt đăng nhập; sai quá thì phải nhập lại mật khẩu.
    if await rate_limit.count_hit(db, f"mfa:token:{token.id}", window_seconds=600) > 5:
        token.used_at = utcnow()
        await db.commit()
        raise expired
    user = await db.get(User, token.user_id, with_for_update=True)
    if user is None or user.totp_enabled_at is None:
        raise expired
    ok, recovery = totp.verify_any(user, body.code)
    if not ok:
        audit(db, action="auth.mfa_failed", entity="user", entity_id=user.id, ip=ip)
        await db.commit()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Mã xác thực không đúng.")
    token.used_at = utcnow()
    if recovery:
        enqueue_email(
            db,
            user.email,
            "security_notice",
            full_name=user.full_name,
            message="Bạn vừa đăng nhập bằng một mã khôi phục. Mỗi mã chỉ dùng được một lần; "
            f"bạn còn {len(user.totp_recovery_hashes or [])} mã.",
        )
    return await _finish_login(
        db, request, response, user, ip, via="recovery_code" if recovery else "totp"
    )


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
    await turnstile.check(request, ip)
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
    password_hash = await hash_password_async(body.password)  # trước khi khoá token
    user = await _consume_token(db, body.token, TokenPurpose.RESET_PASSWORD)
    _weak_password(password_problem(body.password, email=user.email, full_name=user.full_name))

    now = utcnow()
    user.password_hash = password_hash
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
    ok, _ = await verify_password_async(body.current_password, user.password_hash)
    if not ok:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Mật khẩu hiện tại không đúng.")
    _weak_password(password_problem(body.new_password, email=user.email, full_name=user.full_name))
    user.password_hash = await hash_password_async(body.new_password)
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


# ---------- 2FA: thiết lập / tắt ----------


async def _reauth(db: DB, user: User, password: str) -> None:
    """Thao tác bảo mật phải nhập lại mật khẩu (phòng trường hợp phiên bị lấy cắp)."""
    await rate_limit.enforce(db, f"reauth:user:{user.id}", limit=10, window_seconds=HOUR)
    ok, _ = await verify_password_async(password, user.password_hash)
    if not ok:
        await db.commit()  # giữ lượt đếm rate limit
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Mật khẩu không đúng.")


@router.post("/totp/setup")
async def totp_setup(body: PasswordIn, auth: Session, db: DB) -> TotpSetupOut:
    user = auth.user
    if not user.is_member:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Tài khoản chưa được duyệt.")
    if user.totp_enabled_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Xác thực 2 lớp đã được bật.")
    await _reauth(db, user, body.password)
    secret = totp.new_secret()
    totp.set_pending_secret(user, secret)
    await db.commit()
    return TotpSetupOut(secret=secret, otpauth_uri=totp.provisioning_uri(secret, user.email))


@router.post("/totp/enable")
async def totp_enable(body: CodeIn, request: Request, auth: Session, db: DB) -> RecoveryCodesOut:
    user = auth.user
    if user.totp_enabled_at is not None or not user.totp_secret_enc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Hãy bắt đầu thiết lập lại.")
    await rate_limit.enforce(db, f"totp_enable:user:{user.id}", limit=10, window_seconds=600)
    if not totp.verify_code(user, body.code):
        await db.commit()
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Mã không đúng. Kiểm tra giờ trên điện thoại có chính xác không rồi thử lại.",
        )
    user.totp_enabled_at = utcnow()
    codes = totp.new_recovery_codes(user)
    # Các phiên khác chưa qua 2FA → đăng xuất hết, chỉ giữ phiên vừa chứng minh được mã.
    await revoke_all(db, user.id, except_id=auth.session.id)
    audit(
        db,
        action="auth.totp_enabled",
        entity="user",
        entity_id=user.id,
        actor_id=user.id,
        ip=client_ip(request),
    )
    enqueue_email(
        db,
        user.email,
        "security_notice",
        full_name=user.full_name,
        message="Xác thực 2 lớp đã được bật cho tài khoản của bạn.",
    )
    await db.commit()
    return RecoveryCodesOut(recovery_codes=codes)


@router.post("/totp/disable")
async def totp_disable(body: PasswordCodeIn, request: Request, auth: Session, db: DB) -> MessageOut:
    user = auth.user
    if user.role == UserRole.ADMIN:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, detail="Quản trị viên bắt buộc dùng xác thực 2 lớp."
        )
    if user.totp_enabled_at is None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Xác thực 2 lớp chưa bật.")
    await _reauth(db, user, body.password)
    ok, _ = totp.verify_any(user, body.code)
    if not ok:
        await db.commit()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Mã xác thực không đúng.")
    totp.disable(user)
    audit(
        db,
        action="auth.totp_disabled",
        entity="user",
        entity_id=user.id,
        actor_id=user.id,
        ip=client_ip(request),
    )
    enqueue_email(
        db,
        user.email,
        "security_notice",
        full_name=user.full_name,
        message="Xác thực 2 lớp đã bị tắt. Nếu không phải bạn, hãy đổi mật khẩu ngay.",
    )
    await db.commit()
    return MessageOut(message="Đã tắt xác thực 2 lớp.")


@router.post("/totp/recovery-codes")
async def totp_recovery_codes(body: PasswordCodeIn, auth: Session, db: DB) -> RecoveryCodesOut:
    user = auth.user
    if user.totp_enabled_at is None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Xác thực 2 lớp chưa bật.")
    await _reauth(db, user, body.password)
    if not totp.verify_code(user, body.code):
        await db.commit()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Mã xác thực không đúng.")
    codes = totp.new_recovery_codes(user)
    await db.commit()
    return RecoveryCodesOut(recovery_codes=codes)


# ---------- Lời mời ----------


@router.post("/accept-invite")
async def accept_invite(
    body: AcceptInviteIn, request: Request, response: Response, db: DB
) -> MeOut:
    ip = client_ip(request)
    await rate_limit.enforce(db, f"invite:ip:{ip}", limit=20, window_seconds=HOUR)
    password_hash = await hash_password_async(body.password)  # trước khi khoá token
    user = await _consume_token(db, body.token, TokenPurpose.INVITE)
    _weak_password(password_problem(body.password, email=user.email, full_name=user.full_name))
    user.password_hash = password_hash
    user.password_changed_at = utcnow()
    user.email_verified_at = user.email_verified_at or utcnow()  # nhận được thư mời = sở hữu email
    audit(
        db, action="user.invite_accepted", entity="user", entity_id=user.id, actor_id=user.id, ip=ip
    )
    return await _finish_login(db, request, response, user, ip)
