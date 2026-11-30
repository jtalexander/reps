/** The gate every generated quiz question passes before a player sees it. */
import { describe, expect, it } from "vitest";
import { questionProblem, type Question } from "@/domain/quiz";

const q = (prompt: string, labels: string[], correct: string, extra: Partial<Question> = {}): Question =>
  ({
    id: "t:1",
    type: "breakdown",
    playId: "p1",
    prompt,
    kind: "choice",
    choices: labels.map((label, i) => ({ id: `c${i}`, label })),
    answer: `c${labels.indexOf(correct)}`,
    explanation: "",
    diagram: null,
    ...extra,
  }) as Question;

describe("question quality", () => {
  it("rejects a question whose prompt already says the answer", () => {
    // the one a coach caught: a formation saved as a play, asked back to the player
    expect(questionProblem(q('Play call: "Spread Left". What\'s the formation?', ["Spread Left", "Trips Right", "Doubles"], "Spread Left"))).toMatch(/gives the answer away/);
    // the same giveaway hiding inside a longer call, and with RT/LT spelled differently
    expect(questionProblem(q('Play call: "Trips Rt 62 Smash". What\'s the formation?', ["Trips Right", "Doubles Left", "Ace"], "Trips Right"))).toMatch(/gives the answer away/);
  });

  it("keeps a question that makes the player pick the right part of the call", () => {
    // two of the choices are in the call, so reading it isn't enough
    expect(questionProblem(q('Play call: "Trips Right 62 Smash". What\'s the concept?', ["Smash", "Trips Right", "Mesh"], "Smash"))).toBeNull();
    expect(questionProblem(q("Name this formation and its strength.", ["Trips Right", "Trips Left", "Doubles"], "Trips Right"))).toBeNull();
  });

  it("rejects choices that read the same, a single choice, and an empty answer", () => {
    expect(questionProblem(q("Your job?", ["Run a slant", "run a  slant.", "Block"], "Run a slant"))).toMatch(/read the same/);
    expect(questionProblem(q("Your job?", ["Block"], "Block"))).toMatch(/nothing to choose/);
    expect(questionProblem(q("What's the concept?", ["unknown", "Smash", "Mesh"], "unknown"))).toMatch(/no answer/);
  });

  it("allows an honest two-way read and leaves non-choice questions alone", () => {
    expect(questionProblem(q("The end crashes. Give or keep?", ["Give", "Keep"], "Keep"))).toBeNull();
    expect(questionProblem({ ...q("Draw your route.", [], ""), kind: "draw", choices: undefined, answer: "X" } as Question)).toBeNull();
  });
});
