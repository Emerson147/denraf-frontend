export interface ThermalReceiptItem {
  readonly name: string;
  readonly quantity: number;
  readonly lineTotal: number;
  readonly variantLabel?: string;
  readonly note?: string;
}

export interface ThermalReceiptData {
  readonly businessName: string;
  readonly ruc: string;
  readonly address: string;
  readonly businessPhone?: string;
  readonly logoUrl?: string;
  readonly footerMessage?: string;
  readonly documentTitle: string;
  readonly saleNumber: string;
  readonly createdAt: Date;
  readonly clientName: string;
  readonly clientPhone?: string;
  readonly channelLabel: string;
  readonly cashierName?: string;
  readonly items: readonly ThermalReceiptItem[];
  readonly discountAmount?: number;
  readonly discountLabel?: string;
  readonly subtotal: number;
  readonly tax: number;
  readonly taxPercent: number;
  readonly total: number;
  readonly paymentLabel: string;
  readonly amountPaid?: number;
  readonly changeDue?: number;
  readonly qrDataUrl?: string;
  readonly statusBanner?: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Prints an 80mm thermal receipt via an isolated hidden iframe.
 * Avoids both Chrome <dialog> Top-Layer clipping and popup blockers.
 */
export function printThermalReceipt(receipt: ThermalReceiptData, onAfterInvoke?: () => void): void {
  const dateStr = receipt.createdAt.toLocaleString('es-PE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const itemsHtml = receipt.items
    .map((item) => {
      const variantLine = item.variantLabel
        ? `<div class="sub">${escapeHtml(item.variantLabel)}</div>`
        : '';
      const noteLine = item.note
        ? `<div class="sub italic">Nota: ${escapeHtml(item.note)}</div>`
        : '';
      return `
        <tr>
          <td class="qty">${item.quantity}x</td>
          <td class="desc">${escapeHtml(item.name)}${variantLine}${noteLine}</td>
          <td class="amt">S/ ${item.lineTotal.toFixed(2)}</td>
        </tr>`;
    })
    .join('');

  const discountRow =
    receipt.discountAmount && receipt.discountAmount > 0
      ? `<div class="row"><span>${escapeHtml(receipt.discountLabel || 'Descuento')}</span><span>-S/ ${receipt.discountAmount.toFixed(2)}</span></div>`
      : '';

  const amountPaidRow =
    receipt.amountPaid !== undefined
      ? `<div class="row"><span>Importe recibido</span><span>S/ ${receipt.amountPaid.toFixed(2)}</span></div>`
      : '';

  const changeRow =
    receipt.changeDue && receipt.changeDue > 0
      ? `<div class="row bold"><span>Vuelto</span><span>S/ ${receipt.changeDue.toFixed(2)}</span></div>`
      : '';

  const statusBlock = receipt.statusBanner
    ? `<div class="status-banner">${escapeHtml(receipt.statusBanner)}</div>`
    : '';

  const safeLogoUrl =
    receipt.logoUrl && /^https?:\/\/\S+$/i.test(receipt.logoUrl.trim())
      ? receipt.logoUrl.trim()
      : '';

  const logoBlock = safeLogoUrl
    ? `<div class="logo"><img src="${escapeHtml(safeLogoUrl)}" alt="Logo" /></div>`
    : '';

  const phoneLine = receipt.businessPhone
    ? `<div class="muted">Tel: ${escapeHtml(receipt.businessPhone)}</div>`
    : '';

  const footerText = receipt.footerMessage?.trim() || '¡Gracias por su compra!';

  const qrBlock = receipt.qrDataUrl
    ? `<div class="qr"><img src="${receipt.qrDataUrl}" alt="QR" /></div>`
    : '';

  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(receipt.saleNumber)}</title>
  <style>
    @page { size: 80mm auto; margin: 4mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0 auto;
      padding: 8px 6px;
      width: 72mm;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      color: #111;
      background: #fff;
      font-size: 11px;
      line-height: 1.4;
    }
    .center { text-align: center; }
    .logo { margin-bottom: 4px; }
    .logo img { max-width: 44px; max-height: 44px; object-fit: contain; border-radius: 6px; }
    .brand { font-size: 14px; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; }
    .doc { font-size: 11px; font-weight: 700; margin-top: 6px; }
    .num { font-family: ui-monospace, monospace; font-size: 12px; font-weight: 700; margin-top: 2px; }
    .status-banner {
      margin: 6px auto 0;
      padding: 2px 8px;
      border: 1px solid #111;
      display: inline-block;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .muted { color: #555; font-size: 10px; }
    .divider { border-top: 1px dashed #999; margin: 8px 0; }
    .row { display: flex; justify-content: space-between; gap: 8px; margin: 2px 0; }
    .bold { font-weight: 700; }
    .total { font-size: 14px; font-weight: 800; margin-top: 4px; }
    table { width: 100%; border-collapse: collapse; }
    td { vertical-align: top; padding: 3px 0; }
    .qty { width: 24px; font-weight: 700; }
    .desc { padding-right: 6px; }
    .amt { text-align: right; font-weight: 600; white-space: nowrap; }
    .sub { font-size: 9.5px; color: #555; }
    .italic { font-style: italic; }
    .qr { text-align: center; margin-top: 10px; }
    .qr img { width: 84px; height: 84px; }
    .thanks { text-align: center; font-size: 10px; font-weight: 600; margin-top: 6px; }
  </style>
</head>
<body>
  <div class="center">
    ${logoBlock}
    <div class="brand">${escapeHtml(receipt.businessName)}</div>
    <div class="muted">R.U.C. ${escapeHtml(receipt.ruc)}</div>
    <div class="muted">${escapeHtml(receipt.address)}</div>
    ${phoneLine}
    <div class="doc">${escapeHtml(receipt.documentTitle)}</div>
    <div class="num">${escapeHtml(receipt.saleNumber)}</div>
    ${statusBlock}
  </div>
  <div class="divider"></div>
  <div class="row"><span>Fecha: ${escapeHtml(dateStr)}</span><span>${receipt.cashierName ? 'Atendió: ' + escapeHtml(receipt.cashierName) : 'Caja: 01'}</span></div>
  <div class="row"><span>Cliente: ${escapeHtml(receipt.clientName)}</span><span>Canal: ${escapeHtml(receipt.channelLabel)}</span></div>
  ${receipt.clientPhone ? `<div class="muted">Tel: ${escapeHtml(receipt.clientPhone)}</div>` : ''}
  <div class="divider"></div>
  <table>
    <tbody>${itemsHtml}</tbody>
  </table>
  <div class="divider"></div>
  ${discountRow}
  <div class="row"><span>Op. Gravada</span><span>S/ ${receipt.subtotal.toFixed(2)}</span></div>
  <div class="row"><span>I.G.V. (${receipt.taxPercent}%)</span><span>S/ ${receipt.tax.toFixed(2)}</span></div>
  <div class="row total"><span>TOTAL</span><span>S/ ${receipt.total.toFixed(2)}</span></div>
  <div class="divider"></div>
  <div class="row"><span>Forma de pago</span><span class="bold">${escapeHtml(receipt.paymentLabel)}</span></div>
  ${amountPaidRow}
  ${changeRow}
  ${qrBlock}
  <div class="thanks">${escapeHtml(footerText)}</div>
</body>
</html>`;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.setAttribute('aria-hidden', 'true');
  document.body.appendChild(iframe);

  const frameDoc = iframe.contentDocument || iframe.contentWindow?.document;
  const frameWin = iframe.contentWindow;
  if (!frameDoc || !frameWin) {
    iframe.remove();
    return;
  }

  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  const cleanup = () => {
    setTimeout(() => iframe.remove(), 300);
  };

  frameWin.onafterprint = cleanup;
  setTimeout(() => {
    frameWin.focus();
    frameWin.print();
    onAfterInvoke?.();
    setTimeout(() => {
      if (document.body.contains(iframe)) iframe.remove();
    }, 60_000);
  }, 150);
}
