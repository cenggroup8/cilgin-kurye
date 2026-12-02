import assert from "node:assert/strict";
import { test } from "node:test";
import { endResult, listNames } from "../../src/screens/end-model.ts";

test("one winner: the headline names the team and the winner is marked", () => {
  const r = endResult([10, 25, 5, 0], [1], null);
  assert.equal(r.kind, "win");
  assert.deepEqual(r.winners, [1]);
  assert.equal(r.headline, "Yeşil kazandı!");
  assert.equal(r.rows[0]!.label, "Yeşil · 25 · Kazanan");
});

test("all four teams are listed, best first", () => {
  const r = endResult([10, 25, 5, 0], [1], null);
  assert.deepEqual(
    r.rows.map((row) => [row.name, row.score]),
    [
      ["Yeşil", 25],
      ["Mavi", 10],
      ["Mor", 5],
      ["Sarı", 0],
    ],
  );
});

test("the same score keeps the team order", () => {
  const r = endResult([20, 5, 20, 5], [0, 2], null);
  assert.deepEqual(r.rows.map((row) => row.name), ["Mavi", "Mor", "Yeşil", "Sarı"]);
});

test("a draw between two teams names both", () => {
  const r = endResult([20, 5, 20, 0], [0, 2], null);
  assert.equal(r.kind, "draw");
  assert.deepEqual(r.winners, [0, 2]);
  assert.equal(r.headline, "Berabere: Mavi ve Mor");
  assert.deepEqual(r.rows.filter((row) => row.winner).map((row) => row.name), ["Mavi", "Mor"]);
});

test("a draw between three teams uses commas and and", () => {
  assert.equal(endResult([5, 5, 5, 0], [0, 1, 2], null).headline, "Berabere: Mavi, Yeşil ve Mor");
});

test("without a winner in the data the page shows only the scores", () => {
  const r = endResult([3, 2, 1, 0], [], null);
  assert.equal(r.kind, "none");
  assert.equal(r.headline, "Oyun bitti");
  assert.equal(r.rows.some((row) => row.winner), false);
  assert.equal(r.rows.length, 4);
});

test("the own team is marked, also when it is the winner", () => {
  const r = endResult([7, 1, 0, 2], [0], 3);
  assert.equal(r.rows.find((row) => row.team === 3)!.label, "Sarı · 2 · Senin takımın");
  assert.equal(r.rows.find((row) => row.team === 3)!.mine, true);
  assert.equal(endResult([7, 1, 0, 2], [0], 0).rows[0]!.label, "Mavi · 7 · Kazanan · Senin takımın");
  assert.equal(endResult([7, 1, 0, 2], [0], null).rows.some((row) => row.mine), false);
});

test("missing, negative and wrong scores are read as 0, and a decimal is cut", () => {
  const r = endResult([Number.NaN, -5, Infinity, 7.9], [3], null);
  assert.deepEqual(r.rows.map((row) => [row.name, row.score]), [
    ["Sarı", 7],
    ["Mavi", 0],
    ["Yeşil", 0],
    ["Mor", 0],
  ]);
  assert.deepEqual(endResult([4], [0], null).rows.map((row) => row.score), [4, 0, 0, 0]);
  assert.deepEqual(endResult([], [], null).rows.map((row) => row.score), [0, 0, 0, 0]);
});

test("a winner number that is not a team is ignored, and a team is counted once", () => {
  assert.deepEqual(endResult([0, 0, 9, 0], [7, -1, 1.5, 2], null).winners, [2]);
  const r = endResult([0, 9, 0, 0], [1, 1], null);
  assert.equal(r.kind, "win");
  assert.deepEqual(r.winners, [1]);
});

test("listNames", () => {
  assert.equal(listNames([]), "");
  assert.equal(listNames(["Mavi"]), "Mavi");
  assert.equal(listNames(["Mavi", "Yeşil"]), "Mavi ve Yeşil");
  assert.equal(listNames(["Mavi", "Yeşil", "Sarı"]), "Mavi, Yeşil ve Sarı");
});
