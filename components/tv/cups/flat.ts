import { BALL_R, CUP_H, CUP_R, type TablePose } from './pose';

/** The table without 3D: cups as seen from the front, the nearer ones over the others. */
export function paintFlat(g: CanvasRenderingContext2D, w: number, h: number, p: TablePose) {
  const u = Math.min(w / 11.4, h / 5.4);
  const X = (x: number) => w / 2 + x * u;
  const Y = (y: number, z: number) => h * 0.7 + z * u * 0.35 - y * u;
  g.fillStyle = '#4d0f2c';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#3f2190';
  g.fillRect(0, h * 0.5, w, h * 0.5);
  g.fillStyle = '#e8b843';
  g.fillRect(0, h * 0.5 - u * 0.05, w, u * 0.05);
  const ball = () => {
    if (!p.ball.seen) return;
    g.fillStyle = p.ball.gold > 0.5 ? '#ffc21f' : '#ff1f38';
    g.beginPath();
    g.arc(X(p.ball.x), Y(p.ball.y, p.ball.z), BALL_R * u, 0, Math.PI * 2);
    g.fill();
  };
  const order = p.cups.map((c, i) => ({ c, i })).sort((a, b) => a.c.z - b.c.z);
  for (const { c, i } of order) {
    const [x, y] = [X(c.x), Y(c.y, c.z)];
    if (i === p.ballCup && c.tilt < 0.5) ball();
    g.fillStyle = '#2257d8';
    g.strokeStyle = '#f2c14e';
    g.lineWidth = u * 0.06;
    g.beginPath();
    if (c.tilt >= 0.5) g.arc(x, y, CUP_R * u, 0, Math.PI * 2);
    else {
      g.moveTo(x - CUP_R * u, y);
      g.lineTo(x - (CUP_R - 0.19) * u, y - CUP_H * u);
      g.lineTo(x + (CUP_R - 0.19) * u, y - CUP_H * u);
      g.lineTo(x + CUP_R * u, y);
      g.closePath();
    }
    g.fill();
    g.stroke();
    if (c.tilt >= 0.5) {
      g.fillStyle = '#0c1c4e';
      g.beginPath();
      g.arc(x, y, CUP_R * u * 0.85, 0, Math.PI * 2);
      g.fill();
      if (i === p.ballCup) ball();
    }
  }
}
