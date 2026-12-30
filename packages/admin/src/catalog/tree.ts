/** What a tree is made of. */
interface Branch {
  id: string;
  parent_id: string | null;
  name: string;
}

/**
 * Put categories in the order of their tree, each one after the one that holds it.
 *
 * @param categories The categories, in the order that each level has.
 * @returns Them, with how deep they are and the names that lead to them, such as `Home / Lamps`.
 */
export function pathsOf<T extends Branch>(
  categories: readonly T[],
): (T & { depth: number; path: string })[] {
  const under = (
    parent: string | null,
    depth: number,
    start: string,
  ): ReturnType<typeof pathsOf<T>> =>
    categories.flatMap((category) => {
      if (category.parent_id !== parent) return [];
      const path = `${start}${category.name}`;
      return [{ ...category, depth, path }, ...under(category.id, depth + 1, `${path} / `)];
    });
  return under(null, 0, "");
}
