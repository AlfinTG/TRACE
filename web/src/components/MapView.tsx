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
};

export default function MapView({ items, height = 420, emptyLabel, failLabel, noteLabel }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const { t } = useI18n();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    if (mapRef.current) return;
    try {
      const map = L.map(el, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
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
    if (!items.length) return;
    const bounds = L.latLngBounds([]);
    for (const item of items) {
      const marker = L.circleMarker([item.lat, item.lon], {
        radius: 9,
        color: '#0B3048',
        weight: 2,
        fillColor: item.emergency ? '#B9F12F' : '#F2F0E9',
        fillOpacity: 1,
      });
      marker.bindPopup(
        `<div class="map-popup"><strong>${escapeHtml(item.name)}</strong><br/><span>${escapeHtml(item.city || '')}</span><br/><a href="/hospitals/${item.id}">${escapeHtml(t('openDetails'))}</a></div>`
      );
      marker.addTo(layer);
      bounds.extend([item.lat, item.lon]);
    }
    if (items.length === 1) {
      map.setView([items[0].lat, items[0].lon], 14);
    } else {
      map.fitBounds(bounds.pad(0.22), { maxZoom: 14 });
    }
  }, [items, ready, t]);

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
