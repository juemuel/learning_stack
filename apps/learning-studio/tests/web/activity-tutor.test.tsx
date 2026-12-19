// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActivityTutor } from "../../src/web/components/ActivityTutor.js";
import type { TutorClient } from "../../src/web/api/tutor-client.js";
import type { TutorThreadDTO, TutorTurnDTO } from "../../src/shared/tutor-contracts.js";

afterEach(cleanup);
const sourceId = "snap-aaaaaaaaaaaaaaaa";
const props = { sessionId: "sess-1111111111111111", activityId: "a1", sourceId };
const empty: TutorThreadDTO = { activityId: "a1", sourceId, available: true, turns: [] };
const turn: TutorTurnDTO = { id: "turn-1", kind: "question", question: "为什么？", quote: null, level: "hint", status: "succeeded", answer: "先看看本金包含了什么。", error: null, createdAt: "2026-10-25T00:00:00.000Z" };
function client(): TutorClient { return { get: vi.fn(async () => structuredClone(empty)), submit: vi.fn(async () => ({ ...empty, turns: [turn] })) }; }
function show(api: TutorClient, attributes = props) { return render(<ActivityTutor {...attributes} client={api}><p>利息也会产生利息。</p><button>提交原题</button></ActivityTutor>); }

describe("inline activity tutor", () => {
  it("keeps teaching usable, reads lazily, and only asks when explicitly submitted", async () => {
    const api = client(); show(api); const user = userEvent.setup();
    expect(screen.getByRole("button", { name: "提交原题" })).toBeEnabled();
    expect(api.get).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "问助教" }));
    await screen.findByLabelText("我的问题");
    await waitFor(() => expect(api.get).toHaveBeenCalledWith(props.sessionId, props.activityId, sourceId));
    expect(api.submit).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText("我的问题"), "为什么？");
    await user.click(screen.getByRole("button", { name: "发送问题，先给提示" }));
    await screen.findByText(turn.answer!);
    expect(api.submit).toHaveBeenCalledWith(props.sessionId, props.activityId, { sourceId, kind: "question", question: "为什么？", quote: undefined }, expect.any(String));
    await user.click(screen.getByRole("button", { name: "再提示一步" }));
    expect(api.submit).toHaveBeenLastCalledWith(props.sessionId, props.activityId, { sourceId, kind: "next", replyToTurnId: turn.id }, expect.any(String));
    await user.click(screen.getByRole("button", { name: "收起助教" }));
    expect(screen.getByRole("button", { name: "提交原题" })).toBeEnabled();
  });

  it("restores history and continues the exact saved question or changes its example", async () => {
    const api = client(); vi.mocked(api.get).mockResolvedValue({ ...empty, turns: [{ ...turn, level: "guide" }] });
    show(api); const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "问助教" }));
    await screen.findByText(turn.answer!);
    await user.click(screen.getByRole("button", { name: "逐步讲透" }));
    expect(api.submit).toHaveBeenLastCalledWith(props.sessionId, props.activityId, { sourceId, kind: "next", replyToTurnId: turn.id }, expect.any(String));
    await user.click(screen.getByRole("button", { name: "换个例子继续理解" }));
    expect(api.submit).toHaveBeenLastCalledWith(props.sessionId, props.activityId, { sourceId, kind: "example", replyToTurnId: turn.id }, expect.any(String));
  });

  it("shows persisted failures and sends an explicit retry for that turn", async () => {
    const api = client(); vi.mocked(api.get).mockResolvedValue({ ...empty, turns: [{ ...turn, status: "failed", answer: null, error: "这次回答未完成" }] });
    show(api); const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "问助教" }));
    await screen.findByText("这次回答未完成"); expect(api.submit).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "重试这条回答" }));
    expect(api.submit).toHaveBeenCalledWith(props.sessionId, props.activityId, { sourceId, kind: "retry", turnId: turn.id }, expect.any(String));
  });

  it("retries a failed history read without submitting anything", async () => {
    const api = client(); vi.mocked(api.get).mockRejectedValueOnce(new Error("读取失败"));
    show(api); const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "问助教" }));
    await screen.findByText("读取失败"); await user.click(screen.getByRole("button", { name: "重新读取问答" }));
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2)); expect(api.submit).not.toHaveBeenCalled();
  });

  it("discards an old activity response after switching source", async () => {
    let finish!: (value: TutorThreadDTO) => void; const api = client();
    vi.mocked(api.get).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const view = show(api); const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "问助教" }));
    view.rerender(<ActivityTutor {...props} activityId="a2" sourceId="snap-bbbbbbbbbbbbbbbb" client={api}><p>新活动</p></ActivityTutor>);
    await act(async () => { finish({ ...empty, turns: [turn] }); });
    expect(screen.queryByText(turn.answer!)).not.toBeInTheDocument();
    expect(screen.getByText("新活动")).toBeInTheDocument();
  });

  it("captures only teaching text and allows editing the quote", async () => {
    const api = client(); show(api);
    const text = screen.getByText("利息也会产生利息。"); const range = document.createRange(); range.selectNodeContents(text);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
    fireEvent.mouseUp(text);
    const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "引用所选内容提问" }));
    expect(screen.getByLabelText("引用内容（可选）")).toHaveValue("利息也会产生利息。");
    selection.removeAllRanges();
    await user.clear(screen.getByLabelText("引用内容（可选）"));
    await user.type(screen.getByLabelText("引用内容（可选）"), "利息");
    await user.type(screen.getByLabelText("我的问题"), "解释这里");
    await user.click(screen.getByRole("button", { name: "发送问题，先给提示" }));
    expect(api.submit).toHaveBeenCalledWith(props.sessionId, props.activityId, expect.objectContaining({ quote: "利息", kind: "question" }), expect.any(String));
  });

  it("polls a pending saved reply using GET only and protects against double click", async () => {
    const api = client(); vi.mocked(api.get).mockResolvedValueOnce({ ...empty, turns: [{ ...turn, status: "pending", answer: null }] }).mockResolvedValue({ ...empty, turns: [turn] });
    show(api); const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "问助教" }));
    await screen.findByText(/助教正在整理回答/);
    expect(screen.getByRole("button", { name: "发送问题，先给提示" })).toBeDisabled();
    await screen.findByText(turn.answer!, {}, { timeout: 2500 });
    expect(api.submit).not.toHaveBeenCalled();
  });

  it("keeps a new question and quote drafted while an earlier answer is pending", async () => {
    let finish!: (value: TutorThreadDTO) => void;
    const api = client(); vi.mocked(api.submit).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    show(api); const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "问助教" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "给点提示" })).toBeEnabled());
    await user.type(screen.getByLabelText("我的问题"), "为什么？");
    await user.click(screen.getByRole("button", { name: "发送问题，先给提示" }));
    await user.clear(screen.getByLabelText("我的问题")); await user.type(screen.getByLabelText("我的问题"), "等待时写下的第二问");
    await user.type(screen.getByLabelText("引用内容（可选）"), "下一处新引用");
    await act(async () => { finish({ ...empty, turns: [turn] }); });
    expect(screen.getByLabelText("我的问题")).toHaveValue("等待时写下的第二问");
    expect(screen.getByLabelText("引用内容（可选）")).toHaveValue("下一处新引用");
    expect(api.submit).toHaveBeenCalledTimes(1);
  });

  it("does not let an older reopened GET replace a committed POST result", async () => {
    let finishPost!: (value: TutorThreadDTO) => void, finishGet!: (value: TutorThreadDTO) => void;
    const api = client(); vi.mocked(api.submit).mockImplementationOnce(() => new Promise(resolve => { finishPost = resolve; }));
    vi.mocked(api.get).mockResolvedValueOnce(empty).mockImplementationOnce(() => new Promise(resolve => { finishGet = resolve; }));
    show(api); const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "问助教" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "给点提示" })).toBeEnabled());
    await user.type(screen.getByLabelText("我的问题"), "为什么？");
    await user.click(screen.getByRole("button", { name: "发送问题，先给提示" }));
    await user.click(screen.getByRole("button", { name: "收起助教" }));
    await user.click(screen.getByRole("button", { name: "问助教" }));
    await act(async () => { finishPost({ ...empty, turns: [turn] }); });
    expect(screen.getByText(turn.answer!)).toBeInTheDocument();
    await act(async () => { finishGet(empty); });
    expect(screen.getByText(turn.answer!)).toBeInTheDocument();
  });

  it("keeps a confirmed saved reply after a lost POST response and a late older GET", async () => {
    let failPost!: (error: Error) => void, finishGet!: (value: TutorThreadDTO) => void;
    const api = client(); vi.mocked(api.submit).mockImplementationOnce(() => new Promise((_, reject) => { failPost = reject; }));
    vi.mocked(api.get).mockResolvedValueOnce(empty).mockImplementationOnce(() => new Promise(resolve => { finishGet = resolve; })).mockResolvedValue({ ...empty, turns: [turn] });
    show(api); const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "问助教" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "给点提示" })).toBeEnabled());
    await user.type(screen.getByLabelText("我的问题"), "为什么？"); await user.click(screen.getByRole("button", { name: "发送问题，先给提示" }));
    await user.click(screen.getByRole("button", { name: "收起助教" })); await user.click(screen.getByRole("button", { name: "问助教" }));
    await act(async () => { failPost(new Error("响应丢失")); });
    expect(screen.getByText(turn.answer!)).toBeInTheDocument();
    await act(async () => { finishGet(empty); });
    expect(screen.getByText(turn.answer!)).toBeInTheDocument();
  });

  it("does not clear a new quote when explicitly retrying a request containing the old quote", async () => {
    const api = client(); vi.mocked(api.submit).mockRejectedValueOnce(new Error("连接中断"));
    show(api); const user = userEvent.setup(); await user.click(screen.getByRole("button", { name: "问助教" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "给点提示" })).toBeEnabled());
    await user.type(screen.getByLabelText("我的问题"), "为什么？"); await user.type(screen.getByLabelText("引用内容（可选）"), "旧引用");
    await user.click(screen.getByRole("button", { name: "发送问题，先给提示" }));
    await screen.findByRole("button", { name: "重试这次请求" });
    await user.clear(screen.getByLabelText("引用内容（可选）")); await user.type(screen.getByLabelText("引用内容（可选）"), "尚未提交的新引用");
    await user.click(screen.getByRole("button", { name: "重试这次请求" }));
    await screen.findByText(turn.answer!);
    expect(api.submit).toHaveBeenLastCalledWith(props.sessionId, props.activityId, expect.objectContaining({ quote: "旧引用" }), expect.any(String));
    expect(screen.getByLabelText("引用内容（可选）")).toHaveValue("尚未提交的新引用");
  });
});
