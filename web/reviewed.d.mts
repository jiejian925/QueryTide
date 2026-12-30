export const reasons: Record<string, string>;
/** One spelling for questions that differ only in capitals, spaces and marks. */
export function wording(text: unknown): string;
/** How many rows of two results differ, by position. */
export function differences(before: any[], after: any[]): number;
