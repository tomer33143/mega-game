import { shade, uiFont } from '@/components/tv/minigames/fx2d';

/**
 * "אני סיימתי במקום 2": the end of the evening as a picture, to send to friends. Drawn here,
 * on the phone; nothing leaves it until the player picks where to send it.
 */
export async function drawEveningCard(o: {
  place: number;
  of: number;
  chips: number;
  name: string;
  color: string;
  /** The avatar on the page (an emoji or an svg). */
  face: HTMLElement | null;
}): Promise<Blob | null> {
  const W = 1080;
  const H = 1080;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d');
  if (!c) return null;
  const bg = c.createRadialGradient(W / 2, 380, 60, W / 2, 480, 860);
  bg.addColorStop(0, shade(o.color, -0.25));
  bg.addColorStop(0.55, '#2a1566');
  bg.addColorStop(1, '#0d0628');
  c.fillStyle = bg;
  c.fillRect(0, 0, W, H);
  // Rays behind the face.
  c.save();
  c.translate(W / 2, 400);
  c.fillStyle = 'rgba(255,255,255,0.05)';
  for (let i = 0; i < 12; i++) {
    c.rotate(Math.PI / 6);
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(-90, -1000);
    c.lineTo(90, -1000);
    c.fill();
  }
  c.restore();
  const logo = await image('/icon.svg');
  if (logo) c.drawImage(logo, W / 2 - 56, 46, 112, 112);

  c.fillStyle = shade(o.color, -0.55);
  disc(c, W / 2, 414, 190);
  c.fillStyle = o.color;
  disc(c, W / 2, 400, 190);
  c.fillStyle = '#17103a';
  disc(c, W / 2, 400, 168);
  const svg = o.face?.querySelector('svg');
  if (svg) {
    const copy = svg.cloneNode(true) as SVGElement;
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    copy.setAttribute('width', '300');
    copy.setAttribute('height', '300');
    const pic = await image(
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`,
    );
    if (pic) c.drawImage(pic, W / 2 - 150, 250, 300, 300);
  } else {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `210px ${uiFont()}`;
    c.fillStyle = '#fff';
    c.fillText(o.face?.firstChild?.textContent?.trim() || '🎮', W / 2, 414);
  }

  c.direction = 'rtl';
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  const line = (text: string, y: number, size: number, color: string, weight = 900) => {
    let s = size;
    do c.font = `${weight} ${s}px ${uiFont()}`;
    while (c.measureText(text).width > W - 120 && (s -= 4) > 24);
    c.fillStyle = 'rgba(0,0,0,0.45)';
    c.fillText(text, W / 2, y + 7);
    c.fillStyle = color;
    c.fillText(text, W / 2, y);
  };
  line(o.name, 700, 84, '#fff');
  line(
    o.place === 1 ? '👑 ניצחתי את הערב!' : `מקום ${o.place} מתוך ${o.of}`,
    826,
    92,
    ['#ffd24a', '#d6e0f7', '#eda566'][o.place - 1] ?? '#c9b8ff',
  );
  line(`🪙 ${o.chips.toLocaleString('he-IL')} צ׳יפים`, 926, 62, '#fff', 800);
  line('מגה גיים', 1018, 44, 'rgba(255,255,255,0.7)', 800);
  return new Promise((done) => cv.toBlob(done, 'image/png'));
}

const disc = (c: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
};

const image = (src: string): Promise<HTMLImageElement | null> =>
  new Promise((done) => {
    const i = new Image();
    i.onload = () => done(i);
    i.onerror = () => done(null);
    i.src = src;
  });

/** The phone's own share sheet, or a saved picture where there is none. */
export async function shareEvening(blob: Blob): Promise<void> {
  const file = new File([blob], 'mega-game.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch {
      // Closed without sharing.
    }
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
