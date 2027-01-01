import { md } from "@ngriffin_uk/polychat-utility-server/markdown";

export const decisionsTagDescription = md`
# Decisions

Fast, typed judgements from a System One model (TypeSafe Jev). Send a state and a map of
questions; each answer is a choice with probabilities, a score along your levels, a yes/no
probability, or a bounding box. Use confidence to decide when code can act and when to escalate.

Attach \`images\`, \`audio\` or \`videos\` as base64 data URLs and Clef Omni judges them with the
state: PNG, JPEG or WebP images, WAV or MP3 audio, and MP4 or WebM video with its soundtrack.
TypeSafe Jev judges PNG or JPEG images sent as \`assets\` references or image data URLs, answers
\`box\` questions on Jev 1.14 or later, and accepts \`longContext\` for up to 262k tokens of context.
`;
