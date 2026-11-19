// SPDX-License-Identifier: GPL-3.0-only
/**
 * CIGRE TB 880 (2022), Power cable rating examples for calculation tool verification.
 *
 * The brochure's agreed intermediate and final digits are not in the public
 * ELECTRA summary or any source this build could read without the paid TB.
 * The test is skipped rather than filled with invented expected values.
 * Passing a later run against the TB would still leave the method labelled
 * "IEC-style, unverified" until that method is checked against the standard.
 */
import { describe, it } from "vitest";

describe("CIGRE TB 880", () => {
  it.skip("TODO: IEC-style cases once TB 880 inputs and the published digits are available locally. Do not invent expected ampacities. In-scope cases are the land/duct arrangements; pipe-type, submarine and free-air cases are outside Core.", () => {
    // Intentionally empty.
  });
});
