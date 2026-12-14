import { useMemo } from "react";
import { ComposableMap, Geographies, Geography, Line, Marker } from "react-simple-maps";
import { getCoords } from "@/lib/geo";
import { mapColors } from "@/lib/chart-theme";
import { cn } from "@/lib/utils";

const BRAZIL_GEO_ID = "076";

interface GeoShape {
  id: string;
  rsmKey: string;
}

interface RouteMapProps {
  origin: string;
  destination: string;
  /** 0–1: quanto do trajeto já foi percorrido (desenha a parte feita em azul cheio). */
  progress?: number;
  className?: string;
}

/**
 * Mapa compacto de uma rota. Enquadra origem e destino (em vez do Brasil
 * inteiro) para que rotas curtas, como Marília → Londrina, sejam legíveis.
 * A linha se desenha uma vez ao abrir.
 */
export function RouteMap({ origin, destination, progress = 0, className }: RouteMapProps) {
  const a = getCoords(origin);
  const b = getCoords(destination);

  const { center, scale } = useMemo(() => {
    const rad = (deg: number) => (Math.max(Math.abs(deg), 0.3) * Math.PI) / 180;
    // Escala de Mercator que faz o trecho caber nos DOIS eixos do quadro
    // (480×200): rotas curtas ganham zoom, longas cabem inteiras.
    const fit = Math.min((0.65 * 480) / rad(a[0] - b[0]), (0.55 * 200) / rad(a[1] - b[1]));
    return {
      center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number],
      scale: Math.min(9000, Math.max(900, fit)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a[0], a[1], b[0], b[1]]);

  const mid: [number, number] = [a[0] + (b[0] - a[0]) * progress, a[1] + (b[1] - a[1]) * progress];

  return (
    <div
      className={cn("relative overflow-hidden rounded-lg border bg-card", className)}
      role="img"
      aria-label={`Rota de ${origin} para ${destination}`}
    >
      <ComposableMap
        projection="geoMercator"
        projectionConfig={{ center, scale }}
        width={480}
        height={200}
        style={{ width: "100%", height: "100%" }}
      >
        <Geographies geography="/brazil-topo.json">
          {({ geographies }) =>
            geographies
              .filter((geo: GeoShape) => geo.id === BRAZIL_GEO_ID)
              .map((geo: GeoShape) => (
                <Geography
                  key={geo.rsmKey}
                  geography={geo}
                  fill={mapColors.land}
                  stroke={mapColors.border}
                  strokeWidth={0.6}
                  style={{
                    default: { outline: "none" },
                    hover: { outline: "none" },
                    pressed: { outline: "none" },
                  }}
                />
              ))
          }
        </Geographies>

        {/* Trajeto completo, tracejado e discreto. */}
        <Line
          from={a}
          to={b}
          stroke="var(--primary)"
          strokeOpacity={0.35}
          strokeWidth={2}
          strokeDasharray="4 4"
          strokeLinecap="round"
        />
        {/* Parte já percorrida, desenhada ao abrir. */}
        {progress > 0 && (
          <Line
            from={a}
            to={mid}
            stroke="var(--primary)"
            strokeWidth={2.5}
            strokeLinecap="round"
            pathLength={1}
            className="animate-draw-route"
          />
        )}

        <Marker coordinates={a}>
          <circle r={4} fill="var(--card)" stroke="var(--primary)" strokeWidth={2} />
          <CityLabel name={origin} below={a[1] < b[1]} />
        </Marker>
        <Marker coordinates={b}>
          <circle r={5} fill="var(--primary)" stroke="var(--card)" strokeWidth={2} />
          <CityLabel name={destination} below={b[1] <= a[1]} strong />
        </Marker>
      </ComposableMap>
    </div>
  );
}

/**
 * Nome da cidade junto do ponto, do lado oposto ao da outra cidade, para os
 * dois rótulos nunca se sobreporem. O contorno na cor do fundo garante leitura
 * sobre a linha e o mapa.
 */
export function CityLabel({
  name,
  below,
  strong,
}: {
  name: string;
  below: boolean;
  strong?: boolean;
}) {
  return (
    <text
      y={below ? 18 : -11}
      textAnchor="middle"
      paintOrder="stroke"
      stroke="var(--card)"
      strokeWidth={4}
      strokeLinejoin="round"
      fill={strong ? "var(--foreground)" : "var(--muted-foreground)"}
      style={{ fontSize: 12, fontWeight: strong ? 600 : 500, fontFamily: "var(--font-sans)" }}
    >
      {name}
    </text>
  );
}
