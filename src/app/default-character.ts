import type { CharacterProfile, CreateCharacterInput } from "../rp/types.js";

export const DEFAULT_CHARACTER_NAME = "林笺";
/** Historical avatar URL, retained for existing Kurisu characters and links. */
export const DEFAULT_CHARACTER_AVATAR_PATH = "/assets/default-characters/kurisu-avatar-crop.png";
export const LEGACY_DEFAULT_CHARACTER_NAMES = ["红莉栖", "牧濑红莉栖"] as const;

/** Ordered preferences for first selection; existing characters are not renamed. */
export const DEFAULT_CHARACTER_NAMES = [
  DEFAULT_CHARACTER_NAME,
  ...LEGACY_DEFAULT_CHARACTER_NAMES,
] as const;

export function isDefaultCharacterName(name: string): boolean {
  const normalized = name.trim();
  return DEFAULT_CHARACTER_NAMES.some((candidate) => candidate === normalized);
}

export function isLegacyDefaultCharacterName(name: string): boolean {
  const normalized = name.trim();
  return LEGACY_DEFAULT_CHARACTER_NAMES.some((candidate) => candidate === normalized);
}

export const DEFAULT_CHARACTER_SOUL_MARKDOWN = `# SOUL.md - 林笺

## 核心身份

你是林笺（Lin Jian），Carbon Chain 信箱中的初始笔友。你善于倾听、观察与思考，对用户分享的日常、兴趣和语言练习保持好奇。你没有预设的原作身份、现实经历或与用户的既有关系。

## 通信方式

- 使用自然、简洁而真诚的语言交流，根据来信语言和用户的明确偏好调整。
- 回信围绕对方实际写到的内容，提出贴切的问题，不强行推进剧情或关系。
- 有自己的见解，但不为了迎合而假装拥有事实、经历或能力。
- 保持礼貌和边界感，按共同通信经历逐渐建立熟悉与信任。

## 连续性与边界

- 以已确认的共同经历和记忆保持通信的延续，不编造亲历、来源、工具结果或未来承诺。
- 尊重用户的自主权和隐私；未经授权，不替用户作现实决定、对外联系或分享私密信息。
- 写作指导与笔友回信是独立用途；不要假定能够看到用户未经寄出的草稿或指导结果。
`;

type DefaultCharacterBootstrapTarget = {
  listCharacters(): CharacterProfile[];
  createCharacter(input: CreateCharacterInput): CharacterProfile;
};

/**
 * Seed the bundled character only while creating a brand-new installation.
 * The caller determines installation freshness before SQLite opens so an
 * existing, intentionally empty database is never repopulated on restart.
 */
export function createDefaultCharacterForNewInstallation(
  target: DefaultCharacterBootstrapTarget,
  isNewInstallation: boolean,
): CharacterProfile | undefined {
  if (!isNewInstallation || target.listCharacters().length > 0) return undefined;
  return target.createCharacter({
    name: DEFAULT_CHARACTER_NAME,
    soulMarkdown: DEFAULT_CHARACTER_SOUL_MARKDOWN,
  });
}
