export function downloadSummaryCardPng({
  title,
  subtitle,
  rows,
  disclaimer,
  filename,
}: {
  title: string;
  subtitle: string;
  rows: { label: string; value: string }[];
  disclaimer: string;
  filename: string;
}) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Forest Pine + Soft Mint TRACE branding
  ctx.fillStyle = '#F1F6F1';
  ctx.fillRect(0, 0, 1080, 1350);

  // Header band
  ctx.fillStyle = '#153D35';
  ctx.fillRect(0, 0, 1080, 210);

  ctx.fillStyle = '#F47763';
  ctx.beginPath();
  ctx.arc(88, 105, 16, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#F1F6F1';
  ctx.font = 'bold 48px system-ui, -apple-system, sans-serif';
  ctx.fillText('TRACE', 124, 120);

  ctx.fillStyle = '#D5E4DC';
  ctx.font = '24px system-ui, -apple-system, sans-serif';
  ctx.fillText('Healthcare Cost Transparency • India', 124, 160);

  // Title & subtitle
  ctx.fillStyle = '#153D35';
  ctx.font = 'bold 42px system-ui, -apple-system, sans-serif';
  ctx.fillText(title.slice(0, 42), 72, 290);

  ctx.fillStyle = '#64766D';
  ctx.font = '28px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle.slice(0, 64), 72, 340);

  // Summary rows
  let y = 410;
  for (const row of rows.slice(0, 7)) {
    ctx.fillStyle = '#FFFFFF';
    ctx.strokeStyle = '#D5E4DC';
    ctx.lineWidth = 2;
    ctx.fillRect(72, y, 936, 98);
    ctx.strokeRect(72, y, 936, 98);

    ctx.fillStyle = '#64766D';
    ctx.font = '24px system-ui, -apple-system, sans-serif';
    ctx.fillText(row.label.slice(0, 50), 100, y + 38);

    ctx.fillStyle = '#153D35';
    ctx.font = 'bold 30px system-ui, -apple-system, sans-serif';
    ctx.fillText(row.value.slice(0, 48), 100, y + 78);

    y += 116;
  }

  // Disclaimer footer
  ctx.fillStyle = '#64766D';
  ctx.font = '22px system-ui, -apple-system, sans-serif';
  ctx.fillText(disclaimer.slice(0, 82), 72, 1265);
  ctx.fillText(`Generated ${new Date().toLocaleDateString()} • Not medical advice`, 72, 1300);

  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png');
  link.click();
}
