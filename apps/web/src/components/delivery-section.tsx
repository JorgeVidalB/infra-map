import type { ReactNode } from "react";

/** Un apartado de un informe para el cliente: el de entrega o el de revisión. */
export function Section({
  title,
  whole = false,
  children,
}: {
  title: string;
  /** En papel no se parte: si no cabe, pasa entero a la página siguiente. */
  whole?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={`flex flex-col gap-3 ${whole ? "break-inside-avoid" : ""}`}
    >
      <h3 className="break-after-avoid border-b border-line pb-1 text-lg font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** Un texto propio, con sus saltos de línea. */
export function Written({ text }: { text: string }) {
  return <p className="break-words whitespace-pre-wrap">{text}</p>;
}

export function Names({ names }: { names: readonly string[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5">
      {names.map((name) => (
        <li key={name} className="break-words">
          {name}
        </li>
      ))}
    </ul>
  );
}

/** Un nombre y lo que se dice de él. */
export function Pairs({ items }: { items: readonly { name: string; text: string }[] }) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5">
      {items.map(({ name, text }) => (
        <li key={JSON.stringify([name, text])} className="break-inside-avoid wrap-anywhere">
          <span className="font-medium">{name}:</span>{" "}
          <span className="whitespace-pre-wrap">{text}</span>
        </li>
      ))}
    </ul>
  );
}
