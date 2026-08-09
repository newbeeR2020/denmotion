/* ゲーム進行のルール。UI にも保存層にも依存しない純関数だけを置く。 */

// I6: チェーンは 言葉 → 運動 → 言葉 → 運動 … の交互
export const stepKind = (index) => (index % 2 === 0 ? 'text' : 'loop');

// 参加人数 n のとき、各チェーンは n ステップで一巡する（全員がちょうど1回ずつ触る）
export const totalSteps = (n) => n;

/* ラウンド r で、プレイヤー i が担当するチェーンの番号。
   チェーン j はラウンド r にプレイヤー (j + r) % n が担当する、の逆写像。
   これにより同じラウンドで全員が別々のチェーンに割り当てられる。 */
export function chainIndexFor(playerIndex, round, n) {
  return (((playerIndex - round) % n) + n) % n;
}

// 進行状況の表示用。ラウンド r は各チェーンの index r を埋める。
export const roundLabel = (round, n) =>
  round === 0 ? 'お題' : `${round} / ${totalSteps(n) - 1} 巡目`;

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;
export const MAX_TEXT = 60;   // SPEC 第2章: Guess.text は最大 60 文字

export function makeRoomCode(rand = Math.random) {
  // 紛らわしい文字（0/O, 1/I）を除いた 4 文字
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 4; i++) s += alphabet[Math.floor(rand() * alphabet.length)];
  return s;
}
