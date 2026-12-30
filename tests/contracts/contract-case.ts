/** One check of a contract, to register in any test runner. */
export interface ContractCase {
  name: string;
  /** @throws An assertion error when the adapter breaks the contract. */
  run(): Promise<void>;
}

/**
 * Prepare the checks of a contract, each on an adapter of its own.
 *
 * @param createHarness Builds a fresh adapter and what stands for its service.
 * @returns What writes a check: its name, then what it verifies.
 */
export function contractOf<Harness>(createHarness: () => Harness | Promise<Harness>) {
  return (name: string, check: (harness: Harness) => Promise<void> | void): ContractCase => ({
    name,
    run: async () => check(await createHarness()),
  });
}
