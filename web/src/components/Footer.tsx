import { useLayoutEffect, useRef, useState } from 'react';
import { TraceLogo } from './Shell';
import './Footer.css';

const NAV_ITEMS = ['Home', 'Assistant', 'Cost Estimator', 'Care Plans'];
const CAPABILITY_ITEMS = ['Symptom Triage', 'Treatment Cost ML', 'Bill & Report Check'];
const SOCIAL_ICONS = ['code', 'public', 'terminal', 'mail'];

type Wire = { id: string; d: string; group: string };

function bezierH(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.abs(x2 - x1) * 0.52;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${(x1 + dx).toFixed(1)} ${y1.toFixed(1)}, ${(x2 - dx).toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

function bezierV(x1: number, y1: number, x2: number, y2: number): string {
  const dy = Math.abs(y2 - y1) * 0.55;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${x1.toFixed(1)} ${(y1 + dy).toFixed(1)}, ${x2.toFixed(1)} ${(y2 - dy).toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

export default function Footer() {
  const [hovered, setHovered] = useState<string | null>(null);
  const [wires, setWires] = useState<Wire[]>([]);
  const [ports, setPorts] = useState<{ x: number; y: number }[]>([]);

  const containerRef = useRef<HTMLDivElement>(null);
  const hubRef = useRef<HTMLDivElement>(null);
  const navRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const capRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const socialRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const contactRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    function computeWires() {
      const root = containerRef.current;
      const hub = hubRef.current;
      if (!root || !hub) return;

      const rb = root.getBoundingClientRect();
      const hb = hub.getBoundingClientRect();

      const rel = (el: Element | null) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return {
          left: b.left - rb.left,
          right: b.right - rb.left,
          top: b.top - rb.top,
          bottom: b.bottom - rb.top,
          cx: b.left - rb.left + b.width / 2,
          cy: b.top - rb.top + b.height / 2,
        };
      };

      const hubRightX = hb.right - rb.left;
      const hubRightY = hb.top - rb.top + hb.height * 0.5;
      const hubBottomX = hb.left - rb.left + hb.width * 0.48;
      const hubBottomY = hb.bottom - rb.top;

      const nextWires: Wire[] = [];
      const nextPorts: { x: number; y: number }[] = [
        { x: hubRightX, y: hubRightY },
        { x: hubBottomX, y: hubBottomY },
      ];

      socialRefs.current.forEach((el, i) => {
        const p = rel(el);
        if (!p) return;
        nextWires.push({
          id: `social-${i}`,
          group: `social-${i}`,
          d: bezierV(hubBottomX, hubBottomY, p.cx, p.top),
        });
      });

      const navCoords: { left: number; right: number; cy: number }[] = [];
      navRefs.current.forEach((el, i) => {
        const p = rel(el);
        if (!p) return;
        navCoords.push({ left: p.cx, right: p.right, cy: p.cy });
        nextWires.push({
          id: `nav-${i}`,
          group: `nav-${i}`,
          d: bezierH(hubRightX, hubRightY, p.cx, p.cy),
        });
      });

      const capCoords: { cx: number; right: number; cy: number }[] = [];
      capRefs.current.forEach((el, i) => {
        const p = rel(el);
        if (!p) return;
        capCoords.push({ cx: p.cx, right: p.right, cy: p.cy });
        const src = navCoords[Math.min(i + 1, navCoords.length - 1)];
        if (src) {
          nextWires.push({
            id: `cap-${i}`,
            group: `cap-${i}`,
            d: bezierH(src.left + 84, src.cy, p.cx, p.cy),
          });
        }
      });

      const contactPt = rel(contactRef.current);
      if (contactPt && capCoords[0]) {
        nextWires.push({
          id: 'contact',
          group: 'contact',
          d: bezierH(capCoords[0].cx + 115, capCoords[0].cy, contactPt.left - 8, contactPt.cy),
        });
      }

      setWires(nextWires);
      setPorts(nextPorts);
    }

    computeWires();
    const ro = new ResizeObserver(computeWires);
    if (containerRef.current) ro.observe(containerRef.current);
    window.addEventListener('resize', computeWires);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', computeWires);
    };
  }, []);

  return (
    <footer className="tr-footer" aria-label="Site footer">
      <div ref={containerRef} className="tr-footer-inner">
        <svg className="tr-footer-svg" aria-hidden="true">
          {wires.map((w) => {
            const isActive = hovered === w.group;
            return (
              <g key={w.id}>
                <path d={w.d} className="tr-wire-base" />
                <path d={w.d} className="tr-wire-flow" />
                {isActive && <path d={w.d} className="tr-wire-active" />}
              </g>
            );
          })}
          {ports.map((pt, idx) => (
            <circle key={idx} cx={pt.x} cy={pt.y} r={3.5} fill="#B9F52B" />
          ))}
        </svg>

        <div className="tr-footer-grid">
          {/* Column 1: Hub + Social Nodes */}
          <div className="tr-hub-wrap">
            <div ref={hubRef} className="tr-hub-card">
              <div className="tr-hub-title-row">
                <TraceLogo size={26} />
                <h2 className="tr-hub-title">TRACE</h2>
                <span className="tr-hub-tag">HEALTH</span>
              </div>
              <p className="tr-hub-desc">
                Healthcare navigation and indicative cost estimates for Indore &amp; Bhopal.
              </p>
            </div>

            <div className="tr-social-row" aria-label="Links">
              {SOCIAL_ICONS.map((icon, i) => (
                <span
                  key={icon}
                  ref={(el) => {
                    socialRefs.current[i] = el;
                  }}
                  className="tr-social-node"
                  onMouseEnter={() => setHovered(`social-${i}`)}
                  onMouseLeave={() => setHovered(null)}
                  aria-hidden="true"
                >
                  <span className="material-symbols-outlined" style={{ fontSize: 16 }}>
                    {icon}
                  </span>
                </span>
              ))}
            </div>
          </div>

          {/* Column 2: Navigation */}
          <div>
            <h3 className="tr-col-head">NAVIGATION</h3>
            <ul className="tr-node-list">
              {NAV_ITEMS.map((item, i) => (
                <li
                  key={item}
                  className="tr-node-item"
                  onMouseEnter={() => setHovered(`nav-${i}`)}
                  onMouseLeave={() => setHovered(null)}
                >
                  <span
                    ref={(el) => {
                      navRefs.current[i] = el;
                    }}
                    className="tr-node-bullet"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 3: Capabilities */}
          <div>
            <h3 className="tr-col-head">CAPABILITIES</h3>
            <ul className="tr-node-list">
              {CAPABILITY_ITEMS.map((item, i) => (
                <li
                  key={item}
                  className="tr-node-item"
                  onMouseEnter={() => setHovered(`cap-${i}`)}
                  onMouseLeave={() => setHovered(null)}
                >
                  <span
                    ref={(el) => {
                      capRefs.current[i] = el;
                    }}
                    className="tr-node-bullet"
                    aria-hidden="true"
                  />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 4: Contact */}
          <div>
            <h3 className="tr-col-head">CONTACT</h3>
            <div className="tr-contact-list">
              <span
                ref={contactRef}
                className="tr-contact-line"
                onMouseEnter={() => setHovered('contact')}
                onMouseLeave={() => setHovered(null)}
              >
                <span className="material-symbols-outlined tr-contact-icon" aria-hidden="true">
                  mail
                </span>
                hello@tracehealth.in
              </span>
              <span className="tr-contact-line tr-contact-line--muted">
                <span className="material-symbols-outlined tr-contact-icon" aria-hidden="true">
                  language
                </span>
                Indore &amp; Bhopal, IN
              </span>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
