import { configureStore } from "@reduxjs/toolkit";
import chatReducer, { addMessage, fetchChatById, fetchChats, updateChatOptions } from "./chatSlice";
import { dbService } from "../services/dbService";
import { Chat } from "../types";

jest.mock("../services/dbService", () => {
  // The real lock (withChatLock), with the database faked.
  const locks = new Map<number, Promise<void>>();
  const service: any = {
    getAllChats: jest.fn(),
    patchChat: jest.fn(),
    getChatById: jest.fn(),
    updateChat: jest.fn(),
    async withChatLock(id: number, run: () => Promise<unknown>) {
      const before = locks.get(id) || Promise.resolve();
      let release!: () => void;
      const mine = new Promise<void>((r) => (release = r));
      const queue = before.then(() => mine);
      locks.set(id, queue);
      await before;
      try {
        return await run();
      } finally {
        release();
        if (locks.get(id) === queue) locks.delete(id);
      }
    },
  };
  return { dbService: service };
});

const makeStore = () => configureStore({ reducer: { chat: chatReducer } });
const chat = (content: string[]): Chat => ({ id: 1, title: "Aria", timestamp: 0, characterIds: [1], content: content.map((txt) => ({ role: "ai", txt })) }) as unknown as Chat;

// The user's report, 2026-10-27: a background job's refresh, read before
// your reply was saved, put the old chat back on screen.
test("a refresh read before a chat changed doesn't put the older copy back", async () => {
  const store = makeStore();
  (dbService.getAllChats as jest.Mock).mockResolvedValueOnce([chat(["hi"])]);
  await store.dispatch(fetchChats());
  // A refresh starts reading...
  let finishRead!: (c: Chat[]) => void;
  (dbService.getAllChats as jest.Mock).mockReturnValueOnce(new Promise<Chat[]>((r) => (finishRead = r)));
  const refresh = store.dispatch(fetchChats());
  // ...the chat changes on screen meanwhile...
  (dbService.patchChat as jest.Mock).mockResolvedValueOnce(undefined);
  await new Promise((r) => setTimeout(r, 5));
  await store.dispatch(updateChatOptions({ chatId: 1, patch: { muted: true } }));
  // ...and the refresh lands with what it read before.
  finishRead([chat(["hi"])]);
  await refresh;
  expect(store.getState().chat.chats[0].muted).toBe(true);
  // A later refresh, read after the change, is taken as it is.
  await new Promise((r) => setTimeout(r, 5));
  (dbService.getAllChats as jest.Mock).mockResolvedValueOnce([chat(["hi", "new"])]);
  await store.dispatch(fetchChats());
  expect(store.getState().chat.chats[0].content).toHaveLength(2);
});


// 2026-10-28: a god-mode change, which no reply follows, stayed off screen.
// addMessage marked the chat as changed without putting the saved chat on
// screen, so its own refresh was refused and the old copy stayed.
test("a saved message is on screen at once, whatever the refreshes read", async () => {
  const store = makeStore();
  (dbService.getAllChats as jest.Mock).mockResolvedValueOnce([chat(["hi"])]);
  await store.dispatch(fetchChats());
  // Every refresh from here reads the chat as it was before the save.
  (dbService.getAllChats as jest.Mock).mockResolvedValue([chat(["hi"])]);
  (dbService.getChatById as jest.Mock).mockResolvedValueOnce(chat(["hi"]));
  (dbService.updateChat as jest.Mock).mockResolvedValueOnce(1);
  await new Promise((r) => setTimeout(r, 5));
  await store.dispatch(addMessage({ chatId: 1, role: "you", text: "Aria owns a garage", godMode: true }));
  await new Promise((r) => setTimeout(r, 5));
  const content = store.getState().chat.chats[0].content;
  expect(content.map((m) => m.txt)).toEqual(["hi", "Aria owns a garage"]);
  expect(content[1].godMode).toBe(true);
  (dbService.getAllChats as jest.Mock).mockReset();
});

// Long chats (2026-12-17): a re-read hands back all-new objects, which
// redrew every message on screen after each write. Unchanged ones now keep
// the object already in the store.
test("a re-read keeps unchanged messages as the same objects", async () => {
  const store = makeStore();
  (dbService.getAllChats as jest.Mock).mockResolvedValueOnce([chat(["hi", "there"])]);
  await store.dispatch(fetchChats());
  const before = store.getState().chat.chats[0];
  await new Promise((r) => setTimeout(r, 5));
  (dbService.getChatById as jest.Mock).mockResolvedValueOnce(chat(["hi", "there"]));
  await store.dispatch(fetchChatById(1));
  expect(store.getState().chat.chats[0]).toBe(before);
  (dbService.getChatById as jest.Mock).mockResolvedValueOnce(chat(["hi", "there", "new"]));
  await store.dispatch(fetchChatById(1));
  const after = store.getState().chat.chats[0].content;
  expect(after).toHaveLength(3);
  expect(after[0]).toBe(before.content[0]);
  expect(after[1]).toBe(before.content[1]);
});

test("a single-chat re-read read before a change doesn't put the older copy back", async () => {
  const store = makeStore();
  (dbService.getAllChats as jest.Mock).mockResolvedValueOnce([chat(["hi"])]);
  await store.dispatch(fetchChats());
  let finishRead!: (c: Chat) => void;
  (dbService.getChatById as jest.Mock).mockReturnValueOnce(new Promise<Chat>((r) => (finishRead = r)));
  const reread = store.dispatch(fetchChatById(1));
  (dbService.patchChat as jest.Mock).mockResolvedValueOnce(undefined);
  await new Promise((r) => setTimeout(r, 5));
  await store.dispatch(updateChatOptions({ chatId: 1, patch: { muted: true } }));
  finishRead(chat(["hi"]));
  await reread;
  expect(store.getState().chat.chats[0].muted).toBe(true);
});
