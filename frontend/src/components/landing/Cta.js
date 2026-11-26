import Link from "next/link";
import Reveal from "./Reveal";

// Optional: put an image in /public and set its path (e.g. "/cta-bg.jpg").
// If left empty, the built-in topographic SVG background is used.
const CTA_IMAGE = "";

const W = 1600;
const H = 800;
const LINES = 34;

// Deterministic (no Math.random) so server and client render identically
function yAt(i, x) {
  const base = (i / (LINES - 1)) * H * 1.1 - 40;
  const amp = 40 + (i % 5) * 10;
  return (
    base +
    Math.sin(x / 260 + i * 0.35) * amp +
    Math.sin(x / 130 + i * 0.7) * amp * 0.35 +
    Math.cos(x / 520 - i * 0.12) * 60
  );
}

const PATHS = Array.from({ length: LINES }, (_, i) => {
  let d = "";
  for (let x = 0; x <= W; x += 20) {
    d += `${x === 0 ? "M" : "L"}${x} ${yAt(i, x).toFixed(1)} `;
  }
  return d;
});

const DOTS = Array.from({ length: LINES }, (_, i) => i)
  .filter((i) => i % 2 === 0)
  .flatMap((i) =>
    [0.18, 0.43, 0.67, 0.88].map((t, k) => {
      const x = Math.round(W * (t + ((i * 7 + k * 13) % 9) / 100));
      return { x, y: +yAt(i, x).toFixed(1), r: 1.2 + ((i + k) % 3) * 0.6 };
    })
  );

function TopoBackground() {
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      className="h-full w-full"
    >
      <g fill="none" stroke="#63b39c" strokeWidth="1">
        {PATHS.map((d, i) => (
          <path key={i} d={d} strokeOpacity={0.14 + (i % 4) * 0.05} />
        ))}
      </g>
      <g fill="#63b39c">
        {DOTS.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={p.r} fillOpacity="0.45" />
        ))}
      </g>
    </svg>
  );
}

export default function Cta() {
  return (
    <section className="group relative overflow-hidden bg-[#0c1210] text-[#f4f2ec]">
      {/* Background layer: zooms slightly when the pointer is over the section */}
      <div
        aria-hidden="true"
        className="absolute inset-0 origin-center opacity-50 transition-transform duration-[1400ms] ease-out group-hover:scale-[1.04]"
      >
        {CTA_IMAGE ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            alt=""
            src={CTA_IMAGE}
            className="h-full w-full object-cover object-top opacity-80"
          />
        ) : (
          <TopoBackground />
        )}
      </div>

      <div className="ink-grid absolute inset-0 opacity-40" aria-hidden="true" />
      <div
        className="absolute inset-0 bg-gradient-to-r from-[#0c1210] via-[#0c1210]/85 to-[#0c1210]/40"
        aria-hidden="true"
      />

      <div className="relative mx-auto w-full px-6 py-20 lg:px-10 lg:py-28">
        <Reveal className="max-w-2xl">
          <p className="mono-label flex items-center gap-3 text-[#96a29a]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#63b39c] pulse-dot" />
            next incident, one timeline
          </p>
          <h2 className="display mt-5 text-[clamp(2.3rem,4.6vw,3.6rem)] text-[#f4f2ec]">
            Give your team the full picture, not another tab.
          </h2>
          <p className="mt-5 max-w-lg text-[15.5px] leading-[1.7] text-[#b6c1ba]">
            Create an account to see the OpsIntel workspace experience, or read the platform overview to understand how investigations and approvals are structured.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/auth/signup"
              className="group inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-full bg-[#f4f2ec] px-6 py-3.5 text-[14px] font-medium text-[#0c1210] transition-colors hover:bg-[#63b39c]"
            >
              Create account
              <i className="ri-arrow-right-line text-[15px] transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link
              href="/auth/login"
              className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap rounded-full border border-white/25 px-6 py-3.5 text-[14px] font-medium text-[#f4f2ec] transition-colors hover:border-white/60"
            >
              Sign in
            </Link>
          </div>
          <p className="mono mt-7 text-[10.5px] uppercase tracking-[0.14em] text-[#7d8a82]">
            read-first by default · no production writes without approval
          </p>
        </Reveal>
      </div>
    </section>
  );
}