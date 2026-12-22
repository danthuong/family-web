import { AltarScene } from "./AltarScene";
import { FrontGlow, FrontHouse, FrontSky } from "./FrontScene";
import { JourneyPlayer, PicturePlayer } from "./Player";
import { PorchScene } from "./PorchScene";

/** Trang chủ: từ sân nhà thờ họ, qua cửa bức bàn, vào bàn thờ cụ Tổ rồi lùi ra, lặp lại liền mạch. */
export function TempleShow({ className }: { className?: string }) {
  return (
    <JourneyPlayer label="Tranh vẽ nhà thờ họ: sân trước, cửa bức bàn và bàn thờ cụ Tổ" className={className}>
      {/* Thứ tự từ xa tới gần: bàn thờ nằm sau cửa, cửa nằm sau toàn cảnh. */}
      <div key="altar" className="sc-layer" data-layer="altar"><AltarScene id="sc-altar" /></div>
      <div key="porch" className="sc-layer" data-layer="porch"><PorchScene /></div>
      <div key="sky" className="sc-layer" data-layer="sky"><FrontSky id="sc-sky" /></div>
      <div key="house" className="sc-layer" data-layer="house"><FrontHouse id="sc-house" /></div>
      <div key="glow" className="sc-layer" data-layer="glow"><FrontGlow id="sc-glow" /></div>
    </JourneyPlayer>
  );
}

/** Mục "Về dòng họ": chân dung cụ Tổ, khung 4:3. */
export function AncestorPortrait({ className }: { className?: string }) {
  return (
    <PicturePlayer label="Tranh vẽ tượng cụ Tổ trên ngai rồng" caption="Cụ Tổ" note="Vẽ lại từ tượng thờ trong nhà thờ họ" className={className}>
      <div className="sc-layer"><AltarScene id="sc-portrait" /></div>
    </PicturePlayer>
  );
}
