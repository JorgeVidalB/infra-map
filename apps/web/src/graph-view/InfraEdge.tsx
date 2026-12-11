/**
 * Arista recta entre los bordes de dos nodos (como el mock, ADR-022). La geometría viene calculada
 * en `toFlow`; la etiqueta es texto SVG de React Flow (nunca HTML, ADR-009).
 */
import { BaseEdge, getStraightPath, type EdgeProps } from "@xyflow/react";
import { memo } from "react";
import type { InfraFlowEdge } from "./to-flow.ts";

function InfraEdgeView({ id, data, label, markerEnd }: EdgeProps<InfraFlowEdge>) {
  if (!data) return null;
  const [path] = getStraightPath({
    sourceX: data.x1,
    sourceY: data.y1,
    targetX: data.x2,
    targetY: data.y2,
  });
  return (
    <BaseEdge
      id={id}
      path={path}
      {...(markerEnd === undefined ? {} : { markerEnd })}
      label={label}
      labelX={data.labelX}
      labelY={data.labelY}
      labelShowBg
      labelBgPadding={[5, 2]}
      labelBgBorderRadius={4}
    />
  );
}

export const InfraEdge = memo(InfraEdgeView);
