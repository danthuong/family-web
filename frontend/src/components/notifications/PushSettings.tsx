"use client";

import { useEffect, useState } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { disablePush, enablePush, hiddenHelp, readPush, testPush, type PushState } from "@/lib/push";

const message = (e: unknown) => (e instanceof Error ? e.message : "Đã có lỗi xảy ra. Vui lòng thử lại.");

/** Chỗ bật/tắt thông báo trên thiết bị đang dùng. */
export function PushSettings() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    let live = true;
    readPush().then(
      (s) => live && setState(s),
      (e) => {
        if (!live) return;
        setState("off");
        setError(message(e));
      },
    );
    return () => {
      live = false;
    };
  }, []);

  async function run(action: () => Promise<PushState | void>) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      const next = await action();
      if (next) setState(next);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <p className="text-ink-soft">
        Khi có bản tin, sự kiện mới, thông báo sẽ hiện trên màn hình điện thoại hoặc máy tính này, kể cả khi bạn không mở web.
      </p>

      {state === null && <p className="text-ink-soft">Đang kiểm tra thiết bị…</p>}
      {state === "off" && (
        <div>
          <Button onClick={() => run(enablePush)} disabled={busy}>
            {busy ? "Đang bật…" : "Bật thông báo"}
          </Button>
        </div>
      )}
      {state === "on" && (
        <>
          <p className="flex items-center gap-2.5 font-medium">
            <span className="size-2.5 rounded-full bg-emerald-600 dark:bg-emerald-400" aria-hidden />
            Thiết bị này đang nhận thông báo
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="secondary"
              onClick={() =>
                run(async () => {
                  if (await testPush()) setNote(`Thông báo đã tới máy này. ${hiddenHelp()}`);
                  else setError("Đã gửi nhưng sau 20 giây máy này chưa nhận được. Hãy kiểm tra mạng, tắt VPN rồi thử lại.");
                })
              }
              disabled={busy}
            >
              {busy ? "Đang chờ…" : "Gửi thử"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => run(async () => (await disablePush(), "off" as const))}
              disabled={busy}
            >
              Tắt thông báo
            </Button>
          </div>
        </>
      )}
      {state === "denied" && (
        <Alert kind="info">
          Trình duyệt đang chặn thông báo của web này. Bấm biểu tượng bên trái địa chỉ web, tìm mục Thông báo, chọn Cho phép
          rồi tải lại trang.
        </Alert>
      )}
      {state === "ios-install" && (
        <Alert kind="info">
          <p className="mb-2 font-medium">Trên iPhone, iPad cần thêm web vào màn hình chính trước:</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Mở web bằng Safari, bấm nút Chia sẻ (hình vuông có mũi tên lên).</li>
            <li>Chọn Thêm vào MH chính, rồi bấm Thêm.</li>
            <li>Mở web từ biểu tượng Gia phả mới, đăng nhập, vào lại trang này để bật.</li>
          </ol>
          <p className="mt-2">Máy cần iOS 16.4 trở lên.</p>
        </Alert>
      )}
      {state === "unsupported" && (
        <Alert kind="info">Trình duyệt này không nhận được thông báo. Hãy mở web bằng Chrome, Edge, Firefox hoặc Safari bản mới.</Alert>
      )}
      {state === "not-configured" && <Alert kind="info">Máy chủ chưa bật tính năng này. Hãy báo cho quản trị viên.</Alert>}

      {note && <Alert kind="success">{note}</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
    </div>
  );
}
