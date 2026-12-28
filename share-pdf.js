// Share a workout as a PDF (Dec 28). Dark page in the app's look: black background,
// white text, volt green accents. Exercise-first: the list of what was done, with
// changes and PRs only when "Show changes" is on. jsPDF (vendor/jspdf.umd.min.js, MIT)
// is loaded on first use so it never slows the app's start.
import { getAllSessions, getExercises, getGoals } from './db.js';
import { buildShareModel } from './share.js';
import { toast } from './ui-feedback.js';

const BG = [13, 15, 18], CARD = [28, 31, 36], LINE = [44, 48, 54];
const WHITE = [255, 255, 255], DIM = [160, 166, 175], FAINT = [110, 116, 125];
const VOLT = [200, 241, 53], UP = [200, 241, 53], DOWN = [240, 140, 120];

let _jspdf = null;
function loadJsPDF() {
  if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
  if (_jspdf) return _jspdf;
  _jspdf = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/jspdf.umd.min.js';
    s.onload = () => (window.jspdf ? resolve(window.jspdf.jsPDF) : reject(new Error('jsPDF missing')));
    s.onerror = () => { _jspdf = null; reject(new Error('Could not load the PDF maker')); };
    document.head.appendChild(s);
  });
  return _jspdf;
}

// Built-in PDF fonts only cover Latin-1: swap the few characters the model uses.
const pdfText = s => String(s ?? '').replace(/×/g, 'x').replace(/[−–—]/g, '-').replace(/↳/g, '').replace(/[^\x20-\xFF]/g, '');

const longDate = d => {
  if (!d) return '';
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
};

// Lay the model out on US Letter (612 x 792 pt). Rows shrink a little to keep one page;
// past the smallest size they continue on a second page with the same look.
export function drawSharePdf(jsPDF, m) {
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  const W = 612, H = 792, X = 40, R = W - 40;
  const paint = () => { doc.setFillColor(...BG); doc.rect(0, 0, W, H, 'F'); };
  paint();
  doc.setFillColor(...VOLT); doc.roundedRect(X, 36, 56, 5, 2.5, 2.5, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(26); doc.setTextColor(...WHITE);
  const titleLines = doc.splitTextToSize(pdfText(m.title), R - X);
  doc.text(titleLines, X, 74);
  let y = 74 + (titleLines.length - 1) * 30 + 20;
  const time = [m.liftMin != null ? `${m.liftMin} min lifting` : '', m.cardioMin ? `${m.cardioMin} min cardio` : ''].filter(Boolean).join('  ·  ');
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.setTextColor(...DIM);
  doc.text(pdfText([longDate(m.date), time].filter(Boolean).join('  ·  ')), X, y);
  y += 22;

  if (m.showMetrics) {
    const stats = [[String(m.totals.exercises), 'EXERCISES'], [String(m.totals.sets), 'SETS'], [Math.round(m.totals.volume).toLocaleString('en-US'), 'LB LIFTED']];
    if (m.prs) stats.push([String(m.prs), m.prs === 1 ? 'PERSONAL RECORD' : 'PERSONAL RECORDS']);
    const gap = 8, bw = (R - X - gap * (stats.length - 1)) / stats.length;
    stats.forEach(([v, l], i) => {
      const bx = X + i * (bw + gap);
      doc.setFillColor(...CARD); doc.roundedRect(bx, y, bw, 52, 8, 8, 'F');
      doc.setFont('helvetica', 'bold'); doc.setFontSize(20); doc.setTextColor(...WHITE); doc.text(v, bx + 12, y + 25);
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...DIM); doc.text(l, bx + 12, y + 41);
    });
    y += 68;
  }

  // Row size: fit everything on one page when it can (11 pt down to 9 pt).
  const extra = (m.cardio.length ? 30 + m.cardio.length * 16 : 0) + (m.notes ? 60 : 0) + 30;
  let fs = 11, rowGap = 9;
  const rowH = (f, g) => f * 1.25 + g * 2;
  while ((fs > 9) && y + m.exercises.length * rowH(fs, rowGap) + extra > H - 40) { fs -= 0.5; rowGap = Math.max(5, rowGap - 1); }
  const nameW = 210, setX = X + nameW + 12, tagW = m.showMetrics ? 70 : 0, setW = R - setX - tagW - 6;
  let lastSS = null;
  for (const e of m.exercises) {
    const ss = e.supersetId && e.supersetId === lastSS;
    lastSS = e.supersetId;
    doc.setFontSize(fs);
    const nameLines = doc.setFont('helvetica', 'bold').splitTextToSize(pdfText(e.name), nameW - (ss ? 14 : 0) - (e.pr && m.showMetrics ? 26 : 0));
    const setLines = doc.setFont('helvetica', 'normal').splitTextToSize(pdfText(e.sets), setW);
    const h = Math.max(nameLines.length, setLines.length) * fs * 1.25 + rowGap * 2;
    if (y + h > H - 40) { doc.addPage(); paint(); y = 50; }
    const ty = y + rowGap + fs * 0.9;
    doc.setFont('helvetica', 'bold'); doc.setTextColor(...WHITE);
    if (ss) { doc.setTextColor(...FAINT); doc.text('+', X, ty); doc.setTextColor(...WHITE); }
    doc.text(nameLines, X + (ss ? 14 : 0), ty);
    if (e.pr && m.showMetrics) {
      const nx = X + (ss ? 14 : 0) + doc.getTextWidth(nameLines[nameLines.length - 1]) + 6, ny = ty + (nameLines.length - 1) * fs * 1.25;
      doc.setFillColor(...VOLT); doc.roundedRect(nx, ny - fs * 0.75, 20, fs * 0.95, 2, 2, 'F');
      doc.setFontSize(fs * 0.62); doc.setTextColor(...BG); doc.text('PR', nx + 4, ny - fs * 0.05);
      doc.setFontSize(fs);
    }
    doc.setFont('helvetica', 'normal'); doc.setTextColor(225, 228, 232);
    doc.text(setLines, setX, ty);
    if (m.showMetrics && e.change && (e.change.kind === 'up' || e.change.kind === 'down')) {
      doc.setFont('helvetica', 'bold'); doc.setFontSize(fs * 0.85);
      doc.setTextColor(...(e.change.kind === 'up' ? UP : DOWN));
      doc.text(pdfText(e.change.text), R, ty, { align: 'right' });
      doc.setFontSize(fs);
    }
    y += h;
    doc.setDrawColor(...LINE); doc.setLineWidth(0.5); doc.line(X, y, R, y);
  }

  const section = (label) => {
    if (y + 40 > H - 40) { doc.addPage(); paint(); y = 50; }
    y += 24;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(9); doc.setTextColor(...DIM); doc.text(label, X, y);
    y += 6;
  };
  if (m.cardio.length) {
    section('CARDIO');
    doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.setTextColor(...WHITE);
    for (const c of m.cardio) { y += 16; doc.text(pdfText(c), X, y); }
  }
  if (m.notes) {
    section('NOTES');
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(225, 228, 232);
    const lines = doc.splitTextToSize(pdfText(m.notes), R - X);
    y += 14; doc.text(lines, X, y);
  }
  return doc;
}

const fileName = m => `${(m.title || 'Workout').replace(/[^A-Za-z0-9 &+()-]/g, '').trim() || 'Workout'} ${m.date || ''}.pdf`.replace(/\s+/g, ' ');

// The share sheet: two switches (both off), then the phone's own share menu with the PDF.
export async function showShareSheet(session) {
  const overlay = document.getElementById('modal-overlay');
  overlay.classList.remove('hidden');
  overlay.innerHTML = `
    <div class="modal-sheet">
      <h2 class="modal-title">Share workout</h2>
      <p class="settings-hint" style="margin-bottom:12px">Makes a one-page PDF of the exercises, sets and weights.</p>
      <label class="share-opt"><input type="checkbox" id="sh-pt"> Include PT exercises</label>
      <label class="share-opt"><input type="checkbox" id="sh-metrics"> Show changes and PRs</label>
      <label class="share-opt"><input type="checkbox" id="sh-notes"> Include my notes</label>
      <button class="btn btn-primary btn-full" id="sh-go" style="margin-top:14px">Share PDF</button>
      <button class="btn btn-ghost btn-full" id="sh-cancel" style="margin-top:8px">Cancel</button>
    </div>`;
  const close = () => { overlay.classList.add('hidden'); overlay.innerHTML = ''; };
  overlay.querySelector('#sh-cancel').addEventListener('click', close);
  overlay.querySelector('#sh-go').addEventListener('click', async () => {
    const btn = overlay.querySelector('#sh-go');
    btn.disabled = true; btn.textContent = 'Making PDF…';
    try {
      const opts = { showPT: overlay.querySelector('#sh-pt').checked, showMetrics: overlay.querySelector('#sh-metrics').checked, showNotes: overlay.querySelector('#sh-notes').checked };
      const [jsPDF, history, defsList, goals] = await Promise.all([loadJsPDF(), getAllSessions(1000), getExercises(), getGoals()]);
      const defs = Object.fromEntries((defsList || []).map(d => [d.id, d]));
      const ptIds = new Set((goals || []).flatMap(g => (g.items || []).flatMap(i => i.exerciseIds || [])));
      const model = buildShareModel(session, history, defs, ptIds, opts);
      const blob = drawSharePdf(jsPDF, model).output('blob');
      const file = new File([blob], fileName(model), { type: 'application/pdf' });
      close();
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: model.title }); } catch (err) { if (err && err.name !== 'AbortError') throw err; }
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(file); a.download = file.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      }
    } catch (err) {
      close();
      toast(`Could not make the PDF: ${err.message || err}`);
    }
  });
}
