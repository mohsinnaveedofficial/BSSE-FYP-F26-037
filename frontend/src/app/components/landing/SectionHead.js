import Reveal from "./Reveal";

export default function SectionHead({ n, label, title, text, dark = false }) {
  return (
    <Reveal>
      <div
        className="grid gap-8 border-t border-[var(--line)] pt-6 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-start lg:gap-16"
        style={dark ? { borderColor: "rgba(244, 242, 236, 0.18)" } : undefined}
      >
        <div>
          <div className={`mono-label flex items-center gap-3 ${dark ? "text-[#96a29a]" : "text-[#8a918b]"}`}>
            <span>{n}</span>
            <span className="h-px w-6 bg-current opacity-40" />
            <span>{label}</span>
          </div>
          <h2 className={`display mt-4 text-[clamp(2rem,3.6vw,2.9rem)] ${dark ? "text-[#f4f2ec]" : "text-[#0c1210]"}`}>
            {title}
          </h2>
        </div>
        <p className={`max-w-xl text-[15.5px] leading-[1.7] ${dark ? "text-[#b6c1ba]" : "text-[#4c544f]"}`}>{text}</p>
      </div>
    </Reveal>
  );
}