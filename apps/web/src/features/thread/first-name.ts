/** The first word of a name, for a sentence that has already shown it in full. */
export const firstName = (name: string): string => name.split(' ')[0] ?? name;
