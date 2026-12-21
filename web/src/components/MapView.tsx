import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { useI18n } from '../i18n';

export type MapItem = {
  id: number;
  name: string;
  lat: number;
  lon: number;
  emergency?: boolean;
  city?: string;
};

type Props = {
  items: MapItem[];
  height?: number;
  emptyLabel: string;
  failLabel: string;
  noteLabel: string;
  selectedId?: number | null;
  onSelect?: (id: number) => void;
};

export default function MapView({ items, height = 420, emptyLabel, failLabel, noteLabel, selectedId, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const markersRef = useRef<Map<number, { marker: L.Marker; emergency?: boolean }>>(new Map());
  const [tilesFailed, setTilesFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const { t } = useI18n();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (mapRef.current) return;
    try {
      const map = L.map(el, {
        zoomControl: true,
        attributionControl: true,
        scrollWheelZoom: true,
        touchZoom: true,
        doubleClickZoom: true,
        boxZoom: true,
      });
      map.setView([22.75, 75.89], 11);
      const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      });
      let errors = 0;
      tiles.on('tileerror', () => {
        errors += 1;
        if (errors >= 4) setTilesFailed(true);
      });
      tiles.on('tileload', () => {
        errors = 0;
      });
      tiles.addTo(map);
      layerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      setReady(true);
    } catch {
      setTilesFailed(true);
    }
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!ready || !mapRef.current || !layerRef.current) return;
    const map = mapRef.current;
    const layer = layerRef.current;
    layer.clearLayers();
    markersRef.current.clear();
    const valid = items.filter((item) => Number.isFinite(item.lat) && Number.isFinite(item.lon));
    if (!valid.length) return;
    const bounds = L.latLngBounds([]);
    for (const item of valid) {
      const marker = L.marker([item.lat, item.lon], {
        icon: makeMarkerIcon(item.emergency, selectedId === item.id),
      });
      marker.bindPopup(
        `<div class="map-popup"><strong>${escapeHtml(item.name)}</strong><br/><span>${escapeHtml(item.city || '')}</span><br/><a href="/hospitals/${item.id}">${escapeHtml(t('openDetails'))}</a></div>`
      );
      marker.on('click', () => {
        onSelectRef.current?.(item.id);
      });
      marker.addTo(layer);
      markersRef.current.set(item.id, { marker, emergency: item.emergency });
      bounds.extend([item.lat, item.lon]);
    }
    map.invalidateSize();
    if (valid.length === 1) {
      map.setView([valid[0].lat, valid[0].lon], 14);
    } else {
      map.fitBounds(bounds.pad(0.22), { maxZoom: 14 });
    }
  }, [items, ready, t]);

  useEffect(() => {
    if (!ready || !mapRef.current) return;
    markersRef.current.forEach(({ marker, emergency }, id) => {
      const isSelected = selectedId === id;
      marker.setIcon(makeMarkerIcon(emergency, isSelected));
      marker.setZIndexOffset(isSelected ? 500 : 0);
      if (isSelected) {
        marker.openPopup();
        mapRef.current?.panTo(marker.getLatLng(), { animate: true });
      }
    });
  }, [selectedId, ready]);

  return (
    <div className="map-wrap">
      <div ref={containerRef} className="map-canvas" style={{ height }} role="application" aria-label={noteLabel} />
      {!items.length ? <div className="map-fallback map-empty">{emptyLabel}</div> : null}
      {tilesFailed ? (
        <div className="map-fallback map-warning" role="status">
          {failLabel}
        </div>
      ) : null}
      <p className="map-note">{noteLabel}</p>
    </div>
  );
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));
}

function makeMarkerIcon(emergency?: boolean, selected?: boolean) {
  const bg = emergency ? '#F47763' : '#153D35';
  const fg = emergency ? '#153D35' : '#F1F6F1';
  const border = selected ? '#F47763' : emergency ? '#153D35' : '#F1F6F1';
  const size = selected ? 38 : 32;
  const shadow = selected
    ? '0 0 0 4px rgba(244, 119, 99, 0.35), 0 8px 18px rgba(0, 0, 0, 0.45)'
    : '0 4px 12px rgba(0, 0, 0, 0.4)';

  return L.divIcon({
    className: 'trace-kit-marker',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:10px;background:${bg};color:${fg};border:2px solid ${border};display:flex;align-items:center;justify-content:center;box-shadow:${shadow};transition:transform 150ms ease;">
      <svg width="${Math.round(size * 0.56)}" height="${Math.round(size * 0.56)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect x="3" y="7" width="18" height="13" rx="2.5"></rect>
        <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
        <path d="M12 10.5v6"></path>
        <path d="M9 13.5h6"></path>
      </svg>
    </div>`,
  });
}
