import { useMemo, useState } from "react";
import { ComposableMap, Geographies, Geography, Line, Marker } from "react-simple-maps";
import { Route as RouteIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { getCoords } from "@/lib/geo";
import { mapColors, seriesColor } from "@/lib/chart-theme";
import { EmptyState } from "@/shared/components/molecules/EmptyState";
import { CityLabel } from "@/shared/components/organisms/RouteMap";

const BRAZIL_GEO_ID = "076";

interface GeoShape {
  id: string;
  rsmKey: string;
}

export interface TopRoute {
  route: string;
  count: number;
}

/**
 * Mapa e ranking das rotas lado a lado, ligados: passar o mouse (ou o foco)
 * numa rota da lista destaca a linha no mapa, e vice-versa. As linhas se
 * desenham uma única vez, ao abrir o Painel.
 */
export function RoutesCard({ routes }: { routes: TopRoute[] }) {
  const [active, setActive] = useState<number | null>(null);
  const top = routes.slice(0, 8);
  const max = top[0]?.count ?? 1;

  // Enquadra as rotas existentes (com folga) em vez do Brasil inteiro: rotas
  // regionais ficariam minúsculas no mapa nacional.
  const view = useMemo(() => {
    const pts = top.flatMap((r) => r.route.split(" → ").map(getCoords));
    if (pts.length === 0) return { center: [-52, -17] as [number, number], scale: 620 };
    const lons = pts.map((p) => p[0]);
    const lats = pts.map((p) => p[1]);
    const [minLon, maxLon, minLat, maxLat] = [
      Math.min(...lons),
      Math.max(...lons),
      Math.min(...lats),
      Math.max(...lats),
    ];
    const rad = (d: number) => (Math.max(d, 2.5) * Math.PI) / 180;
    const fit = Math.min((0.55 * 520) / rad(maxLon - minLon), (0.5 * 340) / rad(maxLat - minLat));
    return {
      center: [(minLon + maxLon) / 2, (minLat + maxLat) / 2] as [number, number],
      scale: Math.min(3200, Math.max(620, fit)),
    };
  }, [top]);

  return (
    <Card className="border-border/70 shadow-none">
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold">Rotas</CardTitle>
      </CardHeader>
      <CardContent>
        {top.length === 0 ? (
          <EmptyState
            size="compact"
            icon={RouteIcon}
            title="Nenhuma rota ainda"
            description="As rotas mais usadas aparecem conforme os fretes são contratados."
          />
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr] lg:items-center">
            <div
              className="h-[300px] w-full overflow-hidden rounded-lg border bg-card"
              onMouseLeave={() => setActive(null)}
            >
              <ComposableMap
                projection="geoMercator"
                projectionConfig={view}
                width={520}
                height={340}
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
                {top.map((r, i) => {
                  const [orig, dest] = r.route.split(" → ");
                  const a = getCoords(orig);
                  const b = getCoords(dest);
                  const dim = active !== null && active !== i;
                  const on = active === i;
                  return (
                    <g
                      key={r.route}
                      onMouseEnter={() => setActive(i)}
                      style={{
                        opacity: dim ? 0.18 : 1,
                        transition: "opacity var(--dur-base) var(--ease-out)",
                      }}
                    >
                      {/* Faixa invisível mais larga: facilita acertar a linha com o mouse. */}
                      <Line from={a} to={b} stroke="transparent" strokeWidth={12} />
                      <Line
                        from={a}
                        to={b}
                        stroke={seriesColor(i)}
                        strokeWidth={on ? 3.5 : 2}
                        strokeLinecap="round"
                        pathLength={1}
                        className="animate-draw-route"
                        style={{ animationDelay: `${150 + i * 70}ms` }}
                      />
                      <Marker coordinates={a}>
                        <circle
                          r={on ? 4.5 : 3.5}
                          fill={seriesColor(i)}
                          stroke={mapColors.markerStroke}
                          strokeWidth={1.5}
                        />
                        {on && <CityLabel name={orig} below={a[1] < b[1]} />}
                      </Marker>
                      <Marker coordinates={b}>
                        <circle
                          r={on ? 4.5 : 3.5}
                          fill={seriesColor(i)}
                          stroke={mapColors.markerStroke}
                          strokeWidth={1.5}
                        />
                        {on && <CityLabel name={dest} below={b[1] <= a[1]} strong />}
                      </Marker>
                    </g>
                  );
                })}
              </ComposableMap>
            </div>

            <ol className="space-y-1" onMouseLeave={() => setActive(null)}>
              {top.map((r, i) => (
                <li key={r.route}>
                  <button
                    type="button"
                    onMouseEnter={() => setActive(i)}
                    onFocus={() => setActive(i)}
                    onBlur={() => setActive(null)}
                    aria-label={`${r.route}: ${r.count} fretes`}
                    className={cn(
                      "grid w-full grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1 rounded-md px-2 py-1.5 text-left transition-[background-color,opacity] duration-(--dur-base) focus-visible:outline-none",
                      active === i && "bg-primary-subtle",
                      active !== null && active !== i && "opacity-50",
                    )}
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: seriesColor(i) }}
                      aria-hidden="true"
                    />
                    <span className="truncate text-sm">{r.route}</span>
                    <span className="num text-sm font-medium">{r.count}</span>
                    <span className="col-start-2 col-end-4 h-1 overflow-hidden rounded-full bg-muted">
                      <span
                        className="block h-full rounded-full transition-[width] duration-700 ease-(--ease-out)"
                        style={{
                          width: `${Math.max(4, (r.count / max) * 100)}%`,
                          backgroundColor: seriesColor(i),
                        }}
                      />
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
