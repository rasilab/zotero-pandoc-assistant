import * as fs from 'fs/promises';

export interface CslEntry extends Record<string, unknown> {
	id: string;
}

export async function upsertBibliographyFile(filePath: string, entry: CslEntry): Promise<void> {
	const existingEntries = await readBibliographyFile(filePath);
	const nextEntries = upsertCslArray(existingEntries, entry);
	const nextContent = `${JSON.stringify(nextEntries, null, 2)}\n`;
	await fs.writeFile(filePath, nextContent, 'utf8');
}

export function upsertCslArray(entries: Record<string, unknown>[], entry: CslEntry): Record<string, unknown>[] {
	const nextEntries = [...entries];
	const existingIndex = nextEntries.findIndex(candidate => hasMatchingId(candidate, entry.id));

	if (existingIndex >= 0) {
		nextEntries[existingIndex] = entry;
		return nextEntries;
	}

	nextEntries.push(entry);
	return nextEntries;
}

async function readBibliographyFile(filePath: string): Promise<Record<string, unknown>[]> {
	try {
		const fileContent = await fs.readFile(filePath, 'utf8');
		const parsed = JSON.parse(fileContent) as unknown;
		return validateBibliographyArray(parsed, filePath);
	} catch (error) {
		if (isFileMissingError(error)) {
			return [];
		}

		throw error;
	}
}

function validateBibliographyArray(value: unknown, filePath: string): Record<string, unknown>[] {
	if (!Array.isArray(value)) {
		throw new Error(`${filePath} must contain a JSON array.`);
	}

	const invalidIndex = value.findIndex(item => !isJsonObject(item));
	if (invalidIndex >= 0) {
		throw new Error(`${filePath} contains a non-object entry at index ${invalidIndex}.`);
	}

	return value as Record<string, unknown>[];
}

function hasMatchingId(value: Record<string, unknown>, id: string): boolean {
	const candidateId = value.id;
	return typeof candidateId === 'string' && candidateId === id;
}

function isJsonObject(value: unknown): boolean {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFileMissingError(error: unknown): boolean {
	if (!error || typeof error !== 'object') {
		return false;
	}

	return (error as NodeJS.ErrnoException).code === 'ENOENT';
}
