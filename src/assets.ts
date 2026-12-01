// The 30 approved PNG assets. Bundled by Vite so BASE_URL/hashing are handled.
const files = import.meta.glob('../assets/*.png', { eager: true, query: '?url', import: 'default' }) as Record<
  string,
  string
>;

export type AssetName =
  | 'logo' | 'menu-free' | 'menu-help'
  | 'mode-single' | 'mode-coop' | 'mode-versus' | 'mode-free'
  | 'trophy' | 'medal-gold' | 'medal-silver'
  | 'time-up' | 'reverse'
  | 'gift' | 'rainbow' | 'cat' | 'cherry' | 'crown' | 'moon' | 'music' | 'rabbit' | 'sparkle' | 'star' | 'cloud' | 'paw'
  | 'paper' | 'scissors' | 'tape' | 'ribbon' | 'sticker-pack' | 'pen';

export function assetUrl(name: AssetName | string): string {
  const url = files[`../assets/${name}.png`];
  if (!url) throw new Error(`Unknown asset: ${name}`);
  return url;
}
