type Files = Record<string, string>;
/** The schema of a dataset as one text, from whichever files it has. */
export function schemaText(files: Files): string;
/** The same model in one fixed order and layout. */
export function comparable(yaml: string): string;
export function mainFile(names: string[]): string;
/** A model.yml or one of its table files. */
export function isPiece(name: string): boolean;
export function isSchema(name: string): boolean;
