export function Hanko({ label }: { label: string }) {
  const letters = Array.from(label.replace(/\s/g, "")).slice(0, 4);
  const text = letters.length > 0 ? letters.join("") : "社印";
  return (
    <svg className="hanko" viewBox="0 0 80 80" aria-hidden="true">
      <rect x="3" y="3" width="74" height="74" fill="none" stroke="#c0392b" strokeWidth="3" />
      <rect x="8" y="8" width="64" height="64" fill="none" stroke="#c0392b" strokeWidth="1.2" />
      <text x="40" y="46" textAnchor="middle" fill="#c0392b" fontSize={text.length > 2 ? 16 : 22} fontWeight="700">
        {text}
      </text>
    </svg>
  );
}
