// Hinglish (2026-12-19): Hindi and English mixed, written in Roman letters,
// the way people text in India. Models write it badly unless told how,
// DeepSeek most of all: they slip into Devanagari, textbook Hindi, formal
// "aap" everywhere, or English with a few Hindi words bolted on. So a chat
// that's in Hinglish (the world says so, or your own messages are) gets the
// rules and a short example right before the reply, where models follow
// them best, and a reply that still comes back in Devanagari is asked for
// once more.

// Everyday Hindi words as they're spelled in Roman texts. Short, common and
// rarely English, so a few of them in your messages mean Hinglish.
const MARKERS = new Set(
  (
    "hai hain ho hu hoon tha thi the nahi nahin nhi na kya kyu kyun kyon kaise kaisa kaisi kab kahan kaha kidhar " +
    "mein mai main mujhe mujhse mera meri mere tum tu tujhe tera teri tere tumhara tumhari aap aapka apna apni " +
    "hum humko hame hamara yaar yar acha accha achha theek thik haan han bhi toh to sab kuch kuchh bahut bohot " +
    "bht abhi phir fir kal aaj raha rahi rahe karna karo karta karti kar diya liya gaya gayi wala wali wale " +
    "matlab bas chal chalo arre arey bhai didi ji jaldi pata samajh dekho suno bolo bata batao lekin par magar " +
    "kyunki isliye agar ek do kitna kitni koi kisi sach pyaar pyar dil baat baatein mat mujhko usko unko"
  ).split(" ")
);
// Words that are also everyday English, never counted on their own.
const ALSO_ENGLISH = new Set(["to", "the", "do", "par", "main", "mat", "na", "han", "bas", "hum", "kal", "ek", "ji"]);

// Whether these messages (yours, newest last) are written in Hinglish:
// enough distinct Hindi words, and enough of the words overall.
export const looksHinglish = (texts: string[]): boolean => {
  const words = texts.join(" ").toLowerCase().match(/[a-z]+/g) || [];
  if (words.length < 3) return false;
  const hits = words.filter((w) => MARKERS.has(w) && !ALSO_ENGLISH.has(w));
  return new Set(hits).size >= 2 && hits.length / words.length >= 0.12;
};

export const isHinglish = (language: string | undefined): boolean => /hinglish/i.test(language || "");

// The rules, for the note after the chat. The example shows the register;
// it's marked as an example so it isn't copied word for word.
export const hinglishNote = (characterName: string | undefined): string =>
  [
    `[Language: reply in Hinglish, the way people in India text each other${characterName ? `, in ${characterName}'s own voice` : ""}.`,
    "Write only in Roman (English) letters, never Devanagari.",
    "Mix Hindi and English naturally in the same sentence: Hindi for the feeling and the grammar, English where people really use English words (phone, office, movie, sorry, actually, plan).",
    "Use everyday spoken Hindi, not textbook or news Hindi: \"bahut\" not \"atyant\", \"lekin\" not \"parantu\", \"pyaar\" not \"prem\".",
    "Use \"tum\" or \"tu\" with someone close, \"aap\" only for respect. Keep gender right in verbs (main gaya / main gayi, tum aaye / tum aayi).",
    "Spell the common way people text: hai, nahi, kya, acha, theek hai, yaar, kyunki.",
    "Example of the register (don't reuse it): \"Arre tum aa gaye! Kitna wait karwaya yaar, main toh soch rahi thi bhool gaye ho. Chalo ab bata, kya scene hai?\"]",
  ].join(" ");

// How much of a reply is in Devanagari letters, 0 to 1.
export const devanagariShare = (text: string): number => {
  const letters = text.match(/[\p{L}\p{M}]/gu) || [];
  if (!letters.length) return 0;
  const devanagari = letters.filter((c) => /[\u0900-\u097F]/.test(c)).length;
  return devanagari / letters.length;
};

// A Hinglish reply with a fair share of Devanagari is asked for again.
export const needsRomanRetry = (text: string): boolean => devanagariShare(text) > 0.2;

export const romanRetryNote = "[Note from the user: write that reply again in Hinglish using only Roman (English) letters, no Devanagari at all. Same meaning, same tone.]";
