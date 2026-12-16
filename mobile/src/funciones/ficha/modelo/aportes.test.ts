import { describe, expect, it } from "vitest";
import { filasVisibles, hayPlegable } from "./aportes";

describe("filasVisibles", () => {
  it("con cinco o menos las enseña todas", () => {
    expect(filasVisibles([1, 2, 3, 4, 5], false)).toEqual([1, 2, 3, 4, 5]);
    expect(hayPlegable(5)).toBe(false);
  });
  it("con más, las tres que más suman y las dos que más restan", () => {
    expect(filasVisibles([1, 2, 3, 4, 5, 6, 7], false)).toEqual([1, 2, 3, 6, 7]);
    expect(filasVisibles([1, 2, 3, 4, 5, 6, 7], true)).toHaveLength(7);
    expect(hayPlegable(6)).toBe(true);
  });
});
