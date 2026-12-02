# Nonogram Solver

[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/AhmadTurki182/nonogram-solver/rank.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/AhmadTurki182/nonogram-solver/reward.svg)](https://make.fun/c/nonogram-solver-01-run-20261202)

A nonogram (paint-by-numbers) solver in a single TypeScript file, written
for make.fun's "Build the best nonogram solver" bounty
(nonogram-solver-01-run-20261202). One program answers 10 instances in a
single run, inside one 60-second wall budget.

## How it solves

- **Exact line solving.** Each row and column is solved by a forward /
  backward dynamic program over its block placements, intersected to the
  cells forced in every placement. Propagated to a fixed point over the
  whole grid.
- **Full probing (root only).** For every unknown cell, both values are
  tried with propagation; a value that contradicts forces the other.
  This is what cracks the 40–50 tier: the practice 44×43 puzzle falls to
  probing in about a second.
- **Search.** Branching on whole-line placements when a line has few
  (2–24) consistent placements, otherwise on the unknown cell of the
  most-constrained line whose fill/empty placement counts are most
  balanced, majority value first. Placement counts come from a capped
  counting DP, verified against brute force on thousands of small lines.
- **Deterministic budgets.** All work is capped by counted search nodes
  and line solves, never by the wall clock: no clock reads, no
  randomness, so two executions write byte-identical output. A puzzle
  whose budget runs out is answered with its partial grid (unknowns
  empty), so the instance stays answered in the stated format.

## Local practice result

Practice set, `grade-local --driver process`: **score 600,000**
(6 of 10 instances solved). Whole-set wall time about 8 s on this
machine, well inside the 60 s budget. The house baseline
(line-guess 1.0.0) scores 200,000 on the same set, so this entry beats
it threefold.

Honest limit: the four 60–70-a-side instances are not solved. On those
the generator's puzzles are so loose that line solving decides ~2 of
~4,000 cells, a single guess cascades to ~1 cell and never
contradicts, so cell/line search cannot finish them in the budget; they
are capped small on purpose to protect the set's wall time. This is a
long shot, not a contender for first place.

## Files

- `main.ts` — the whole solver. Node 22, plain JavaScript, no
  dependencies; it reads, imports or execs no other file.
- `LICENSE` — MIT.
