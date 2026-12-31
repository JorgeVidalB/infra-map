/** Los campos del borrador de un informe de revisión (ADR-068): cada hallazgo y lo revisado a mano. */
import {
  EFFORTS,
  MAX_REVIEW_CHECKS,
  missingIn,
  REVIEW_LINE_MAX,
  REVIEW_PRIORITIES,
  REVIEW_TEXT_MAX,
  RISKS,
  withRisk,
  type ReviewAlert,
  type ReviewCheck,
  type ReviewFinding,
} from "@infra-map/graph-schema/review-report";
import { useState } from "react";
import {
  EFFORT_LABELS,
  EFFORT_NOTES,
  LEVEL_LABELS,
  PRIORITY_LABELS,
  RISK_LABELS,
  RISK_STYLES,
} from "../components/report-styles.ts";
import { placeText, Tag } from "../components/ReviewSheet.tsx";
import { ConfirmButton, Field, INPUT, SECONDARY } from "../components/ui.tsx";

export function TextField({
  label,
  hint = "",
  value,
  rows = 2,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  rows?: number;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <textarea
        rows={rows}
        maxLength={REVIEW_TEXT_MAX}
        placeholder={hint}
        className={INPUT}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

export function LineField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <input
        maxLength={REVIEW_LINE_MAX}
        autoComplete="off"
        className={INPUT}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </Field>
  );
}

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  /** Sin valor, hay que elegir. */
  value: T | null;
  onChange: (value: T) => void;
}) {
  return (
    <Field label={label}>
      <select
        className={INPUT}
        value={value ?? ""}
        onChange={(event) => {
          const chosen = options.find((option) => option.value === event.target.value);
          if (chosen) onChange(chosen.value);
        }}
      >
        {value === null && <option value="">Elige uno</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

const RISK_OPTIONS = RISKS.map((value) => ({ value, label: RISK_LABELS[value] }));
const EFFORT_OPTIONS = EFFORTS.map((value) => ({
  value,
  label: `${EFFORT_LABELS[value]}: ${EFFORT_NOTES[value]}`,
}));
const PRIORITY_OPTIONS = REVIEW_PRIORITIES.map((value) => ({
  value,
  label: PRIORITY_LABELS[value],
}));

function AlertPlaces({ alert: { level, places, placeCount } }: { alert: ReviewAlert }) {
  const more = placeCount - places.length;
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-sunken p-3 text-xs">
      <p>Infra Map lo da como «{LEVEL_LABELS[level].toLowerCase()}». En el informe sale dónde:</p>
      <ul className="font-mono">
        {places.map((place) => (
          <li key={placeText(place)} className="break-all">
            {placeText(place)}
          </li>
        ))}
      </ul>
      {more > 0 && <p>y {more} más.</p>}
      {placeCount === 0 && <p>El mapa no dice en qué archivo.</p>}
    </div>
  );
}

export function FindingEditor({
  finding,
  alert,
  startOpen,
  onChange,
  onRemove,
}: {
  finding: ReviewFinding;
  /** El aviso del mapa del que sale, si no es manual. */
  alert: ReviewAlert | undefined;
  startOpen: boolean;
  onChange: (finding: ReviewFinding) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const { manual, title, risk, discarded } = finding;
  const missing = missingIn(finding);
  const name = title.trim() || "Hallazgo sin título";
  const set = (changes: Partial<ReviewFinding>) => onChange({ ...finding, ...changes });
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="rounded-lg border border-line p-3"
    >
      <summary className="cursor-pointer text-sm">
        <span className={`font-medium wrap-anywhere ${discarded ? "line-through" : ""}`}>
          {name}
        </span>{" "}
        {discarded ? (
          <span className="text-muted">Descartado</span>
        ) : (
          <Tag style={RISK_STYLES[risk]}>Riesgo {RISK_LABELS[risk].toLowerCase()}</Tag>
        )}{" "}
        <span className="text-xs text-muted">{manual ? "Manual" : "Infra Map"}</span>
        {missing.length > 0 && (
          <span className="block text-xs text-err">Falta: {missing.join(", ")}.</span>
        )}
      </summary>
      <fieldset aria-label={name} className="mt-3 flex min-w-0 flex-col gap-3">
        {!manual && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={discarded}
              onChange={(event) => set({ discarded: event.target.checked })}
            />
            Es un aviso falso: descartarlo
          </label>
        )}
        {alert && <AlertPlaces alert={alert} />}
        {discarded ? (
          <TextField
            label="Por qué se descarta (el cliente lo leerá)"
            value={finding.discardReason}
            onChange={(discardReason) => set({ discardReason })}
          />
        ) : (
          <>
            <LineField label="Hallazgo" value={title} onChange={(next) => set({ title: next })} />
            <div className="grid gap-3 sm:grid-cols-[1fr_2fr_1fr]">
              <Choice
                label="Riesgo"
                options={RISK_OPTIONS}
                value={risk}
                onChange={(next) => onChange(withRisk(finding, next))}
              />
              <Choice
                label="Esfuerzo"
                options={EFFORT_OPTIONS}
                value={finding.effort}
                onChange={(effort) => set({ effort })}
              />
              <Choice
                label="Prioridad"
                options={PRIORITY_OPTIONS}
                value={finding.priority}
                onChange={(priority) => set({ priority })}
              />
            </div>
            <TextField
              label="Qué puede pasar"
              value={finding.why}
              onChange={(why) => set({ why })}
            />
            <TextField
              rows={3}
              label={manual ? "Evidencia" : "Más evidencia (opcional)"}
              hint="Archivo y línea, o cómo lo comprobaste. No pegues claves."
              value={finding.evidence}
              onChange={(evidence) => set({ evidence })}
            />
            <TextField
              label="Qué hacer"
              rows={3}
              value={finding.todo}
              onChange={(todo) => set({ todo })}
            />
          </>
        )}
        {manual && (
          <span className="self-start">
            <ConfirmButton label="Quitar" target={name} disabled={false} onConfirm={onRemove} />
          </span>
        )}
      </fieldset>
    </details>
  );
}

/** Lo que Infra Map no revisa y la persona sí: sale en el informe con hasta dónde se llegó. */
export function ChecksEditor({
  notReviewed,
  checked,
  onChange,
}: {
  notReviewed: readonly string[];
  checked: readonly ReviewCheck[];
  onChange: (checked: ReviewCheck[]) => void;
}) {
  const [other, setOther] = useState("");
  const byTopic = new Map(checked.map((check) => [check.topic, check]));
  const topics = [...new Set([...notReviewed, ...byTopic.keys()])];
  const isFull = checked.length >= MAX_REVIEW_CHECKS;
  const add = (topic: string) => onChange([...checked, { topic, how: "" }]);
  const newTopic = other.trim();
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 text-sm">
      <legend className="mb-1 font-medium">Qué revisaste a mano</legend>
      <p className="text-muted">
        Lo que marques deja de salir en «Qué no se revisó». Di hasta dónde llegaste.
      </p>
      {topics.map((topic) => {
        const check = byTopic.get(topic);
        return (
          <div key={topic} className="flex flex-col gap-2">
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={check !== undefined}
                disabled={check === undefined && isFull}
                onChange={() =>
                  check ? onChange(checked.filter((item) => item !== check)) : add(topic)
                }
              />
              <span className="min-w-0 wrap-anywhere">{topic}</span>
            </label>
            {check && (
              <textarea
                rows={2}
                aria-label={`Cómo revisaste: ${topic}`}
                placeholder="Con qué herramienta o qué partes miraste."
                maxLength={REVIEW_TEXT_MAX}
                className={`${INPUT} ml-6`}
                value={check.how}
                onChange={(event) =>
                  onChange(
                    checked.map((item) =>
                      item === check ? { topic, how: event.target.value } : item,
                    ),
                  )
                }
              />
            )}
          </div>
        );
      })}
      <div className="flex flex-wrap items-end gap-2">
        <LineField label="Otra cosa que revisaste" value={other} onChange={setOther} />
        <button
          type="button"
          className={SECONDARY}
          disabled={newTopic === "" || topics.includes(newTopic) || isFull}
          onClick={() => {
            add(newTopic);
            setOther("");
          }}
        >
          Añadir
        </button>
      </div>
    </fieldset>
  );
}
