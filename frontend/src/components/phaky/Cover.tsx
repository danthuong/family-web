import { FretFrame } from "@/components/phaky/Fret";
import { TempleDrawing } from "@/components/site/TempleDrawing";

// Câu đối thường gặp trên phả đồ, treo hai bên như ở nhà thờ.
const LEFT = "Tổ tiên công đức muôn đời thịnh".split(" ");
const RIGHT = "Con cháu thảo hiền vạn kiếp vinh".split(" ");

export function Cover({ clan, branch, origin, summary, date }: { clan: string; branch: string | null; origin: string | null; summary: string; date: string }) {
  // Tên dài thì chữ nhỏ lại cho vừa giữa hai câu đối.
  const size = Math.min(25, 122 / (clan.length * 0.54));
  return (
    <section className="phaky-cover">
      <svg viewBox="0 0 210 296" role="img" aria-label={`Gia phả ${clan}`}>
        <FretFrame w={210} h={296} />
        <g textAnchor="middle">
          <text x={105} y={62} fontSize={9} letterSpacing={3.2} fill="#8b5e34" fontWeight={500}>
            GIA PHẢ
          </text>
          <path d="M85 70 H100 M110 70 H125 M105 67.4 L107.6 70 L105 72.6 L102.4 70 Z" stroke="#c8963e" strokeWidth={0.5} fill="none" />
          <text x={105} y={98} fontSize={size} fontWeight={700} fill="#b3261e">
            {clan}
          </text>
          {branch && (
            <text x={105} y={115} fontSize={Math.min(7, 240 / branch.length)} fill="#1c1c1e">
              {branch}
            </text>
          )}
          {origin && (
            <text x={105} y={branch ? 125 : 115} fontSize={Math.min(5.2, 220 / origin.length)} fill="#55555b">
              {origin}
            </text>
          )}
          <text x={105} y={250} fontSize={5} fill="#1c1c1e">
            {summary}
          </text>
          <text x={105} y={259} fontSize={4.6} fill="#55555b">
            {date}
          </text>
          {[LEFT, RIGHT].map((words, k) => (
            <g key={k} fontSize={5.8} fontWeight={600} fill="#8b5e34">
              <rect x={k ? 167 : 25} y={72} width={18} height={92} rx={1.2} fill="none" stroke="#c8963e" strokeWidth={0.45} />
              {words.map((t, i) => (
                <text key={i} x={k ? 176 : 34} y={82.5 + i * 12.4}>
                  {t}
                </text>
              ))}
            </g>
          ))}
        </g>
      </svg>
      <TempleDrawing className="phaky-temple" />
    </section>
  );
}
