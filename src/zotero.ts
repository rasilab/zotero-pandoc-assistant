import * as childProcess from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { CslEntry } from './bibliography';

const SQLITE_BIN = 'sqlite3';
const SQLITE_ARGS = ['-readonly', '-tabs'];
const SQLITE_MAX_BUFFER = 20 * 1024 * 1024;
const TITLE_FIELD_ID = 1;
const DATE_FIELD_ID = 6;

const ITEM_TYPE_TO_CSL_TYPE: Record<string, string> = {
	journalArticle: 'article-journal',
	book: 'book',
	bookSection: 'chapter',
	conferencePaper: 'paper-conference',
	thesis: 'thesis',
	webpage: 'webpage',
	report: 'report',
	preprint: 'article'
};

export interface ZoteroPaths {
	zoteroDbPath: string;
	betterBibtexDbPath: string;
}

export interface SearchCandidate {
	itemID: number;
	citekey: string;
	title: string;
	firstAuthor: string;
	year: string;
}

export interface CreatorRecord {
	firstName: string;
	lastName: string;
	fieldMode: number;
	creatorType: string;
	orderIndex: number;
}

export function getDefaultZoteroPaths(): ZoteroPaths {
	const zoteroDirectory = path.join(os.homedir(), 'Zotero');
	return {
		zoteroDbPath: path.join(zoteroDirectory, 'zotero.sqlite'),
		betterBibtexDbPath: path.join(zoteroDirectory, 'better-bibtex.sqlite')
	};
}

export function validateZoteroPaths(paths: ZoteroPaths): string[] {
	const missing: string[] = [];

	if (!fileExists(paths.zoteroDbPath)) {
		missing.push(paths.zoteroDbPath);
	}

	if (!fileExists(paths.betterBibtexDbPath)) {
		missing.push(paths.betterBibtexDbPath);
	}

	return missing;
}

export function loadSearchCandidates(paths: ZoteroPaths): SearchCandidate[] {
	const bbtUri = toSqliteUri(paths.betterBibtexDbPath);
	const sql = `
ATTACH DATABASE '${escapeSqlText(bbtUri)}' AS bbt;
SELECT
  ck.itemID,
  ck.citationKey,
  REPLACE(REPLACE(COALESCE(tv.value, ''), char(10), ' '), char(9), ' '),
  REPLACE(REPLACE(COALESCE(c.lastName, ''), char(10), ' '), char(9), ' '),
  CASE
    WHEN dv.value IS NULL THEN ''
    ELSE substr(dv.value, 1, 4)
  END
FROM bbt.citationkey ck
JOIN items i ON i.itemID = ck.itemID
LEFT JOIN deletedItems di ON di.itemID = i.itemID
LEFT JOIN itemData td ON td.itemID = i.itemID AND td.fieldID = ${TITLE_FIELD_ID}
LEFT JOIN itemDataValues tv ON tv.valueID = td.valueID
LEFT JOIN itemData dd ON dd.itemID = i.itemID AND dd.fieldID = ${DATE_FIELD_ID}
LEFT JOIN itemDataValues dv ON dv.valueID = dd.valueID
LEFT JOIN itemCreators ic ON ic.itemID = i.itemID AND ic.orderIndex = 0
LEFT JOIN creators c ON c.creatorID = ic.creatorID
WHERE di.itemID IS NULL
  AND ck.citationKey <> ''
ORDER BY ck.citationKey COLLATE NOCASE;
`;
	const rows = runSqlite(paths.zoteroDbPath, sql);

	return rows
		.map(columns => ({
			itemID: Number(columns[0]),
			citekey: columns[1] ?? '',
			title: columns[2] ?? '',
			firstAuthor: columns[3] ?? '',
			year: sanitizeYear(columns[4] ?? '')
		}))
		.filter(row => Number.isFinite(row.itemID) && row.itemID > 0 && row.citekey.length > 0);
}

export function loadCslEntryForItem(paths: ZoteroPaths, itemID: number, citekey: string): CslEntry {
	const safeItemID = validateItemID(itemID);
	const fields = loadItemFields(paths, safeItemID);
	const creators = loadItemCreators(paths, safeItemID);
	const itemType = loadItemType(paths, safeItemID);
	return buildCslEntry(citekey, itemType, fields, creators);
}

export function parseYear(value: string): number | undefined {
	const yearMatch = value.match(/\b(\d{4})\b/);
	if (!yearMatch) {
		return undefined;
	}

	return Number(yearMatch[1]);
}

export function buildCslEntry(
	citekey: string,
	itemType: string,
	fields: Map<string, string>,
	creators: CreatorRecord[]
): CslEntry {
	const entry: CslEntry = {
		id: citekey,
		type: ITEM_TYPE_TO_CSL_TYPE[itemType] ?? 'article'
	};

	const title = fields.get('title');
	if (title) {
		entry.title = title;
	}

	const authors = toCslAuthors(creators);
	if (authors.length > 0) {
		entry.author = authors;
	}

	const year = parseYear(fields.get('date') ?? '');
	if (year !== undefined) {
		const issued: Record<string, number[][]> = {};
		issued['date-parts'] = [[year]];
		entry.issued = issued;
	}

	addFieldIfPresent(entry, 'DOI', fields.get('DOI'));
	addFieldIfPresent(entry, 'URL', fields.get('url'));
	addFieldIfPresent(entry, 'container-title', fields.get('publicationTitle'));
	addFieldIfPresent(entry, 'volume', fields.get('volume'));
	addFieldIfPresent(entry, 'issue', fields.get('issue'));
	addFieldIfPresent(entry, 'page', fields.get('pages'));
	addFieldIfPresent(entry, 'publisher', fields.get('publisher'));
	addFieldIfPresent(entry, 'PMID', fields.get('PMID') ?? extractIdentifierFromExtra(fields.get('extra'), 'PMID'));
	addFieldIfPresent(entry, 'PMCID', fields.get('PMCID') ?? extractIdentifierFromExtra(fields.get('extra'), 'PMCID'));

	return entry;
}

function toCslAuthors(creators: CreatorRecord[]): Array<Record<string, string>> {
	const authorLikeCreators = creators.filter(creator => creator.creatorType === 'author');
	const fallbackCreators = creators.filter(creator => creator.creatorType === 'editor');
	const selectedCreators = authorLikeCreators.length > 0 ? authorLikeCreators : fallbackCreators;

	return selectedCreators
		.map(toCslName)
		.filter((name): name is Record<string, string> => name !== undefined);
}

function toCslName(creator: CreatorRecord): Record<string, string> | undefined {
	if (creator.fieldMode === 1 && creator.lastName.length > 0) {
		return { literal: creator.lastName };
	}

	if (creator.lastName.length > 0 && creator.firstName.length > 0) {
		return { family: creator.lastName, given: creator.firstName };
	}

	if (creator.lastName.length > 0) {
		return { family: creator.lastName };
	}

	if (creator.firstName.length > 0) {
		return { literal: creator.firstName };
	}

	return undefined;
}

function addFieldIfPresent(target: Record<string, unknown>, key: string, value: string | undefined): void {
	if (!value || value.length === 0) {
		return;
	}

	target[key] = value;
}

function extractIdentifierFromExtra(extra: string | undefined, label: 'PMID' | 'PMCID'): string | undefined {
	if (!extra || extra.length === 0) {
		return undefined;
	}

	const pattern = new RegExp(`^${label}\\s*:\\s*(.+)$`, 'im');
	const match = extra.match(pattern);
	if (!match || match.length < 2) {
		return undefined;
	}

	const value = match[1].trim();
	if (value.length === 0) {
		return undefined;
	}

	return value;
}

function loadItemFields(paths: ZoteroPaths, itemID: number): Map<string, string> {
	const sql = `
SELECT
  f.fieldName,
  REPLACE(REPLACE(COALESCE(v.value, ''), char(10), ' '), char(9), ' ')
FROM itemData d
JOIN itemDataValues v ON v.valueID = d.valueID
JOIN fieldsCombined f ON f.fieldID = d.fieldID
WHERE d.itemID = ${itemID};
`;
	const rows = runSqlite(paths.zoteroDbPath, sql);
	const fieldMap = new Map<string, string>();

	rows.forEach(columns => {
		const fieldName = columns[0] ?? '';
		const value = columns[1] ?? '';
		if (fieldName.length > 0) {
			fieldMap.set(fieldName, value);
		}
	});

	return fieldMap;
}

function loadItemCreators(paths: ZoteroPaths, itemID: number): CreatorRecord[] {
	const sql = `
SELECT
  REPLACE(REPLACE(COALESCE(c.firstName, ''), char(10), ' '), char(9), ' '),
  REPLACE(REPLACE(COALESCE(c.lastName, ''), char(10), ' '), char(9), ' '),
  COALESCE(c.fieldMode, 0),
  ct.creatorType,
  ic.orderIndex
FROM itemCreators ic
JOIN creators c ON c.creatorID = ic.creatorID
JOIN creatorTypes ct ON ct.creatorTypeID = ic.creatorTypeID
WHERE ic.itemID = ${itemID}
ORDER BY ic.orderIndex;
`;
	const rows = runSqlite(paths.zoteroDbPath, sql);

	return rows.map(columns => ({
		firstName: columns[0] ?? '',
		lastName: columns[1] ?? '',
		fieldMode: Number(columns[2] ?? '0'),
		creatorType: columns[3] ?? '',
		orderIndex: Number(columns[4] ?? '0')
	})).sort((left, right) => left.orderIndex - right.orderIndex);
}

function loadItemType(paths: ZoteroPaths, itemID: number): string {
	const sql = `
SELECT it.typeName
FROM items i
JOIN itemTypesCombined it ON it.itemTypeID = i.itemTypeID
WHERE i.itemID = ${itemID}
LIMIT 1;
`;
	const rows = runSqlite(paths.zoteroDbPath, sql);
	return rows[0]?.[0] ?? '';
}

function validateItemID(itemID: number): number {
	if (!Number.isInteger(itemID) || itemID <= 0) {
		throw new Error(`Invalid Zotero itemID: ${itemID}`);
	}

	return itemID;
}

function sanitizeYear(value: string): string {
	const year = parseYear(value);
	if (year === undefined) {
		return '';
	}

	return String(year);
}

function runSqlite(databasePath: string, sql: string): string[][] {
	try {
		const output = childProcess.execFileSync(
			SQLITE_BIN,
			[...SQLITE_ARGS, toSqliteUri(databasePath), sql],
			{ encoding: 'utf8', maxBuffer: SQLITE_MAX_BUFFER }
		);
		return parseTabSeparatedRows(output);
	} catch (error) {
		throw toReadableSqlError(error, databasePath);
	}
}

function parseTabSeparatedRows(output: string): string[][] {
	const cleanedOutput = output.endsWith('\n') ? output.slice(0, -1) : output;
	if (cleanedOutput.length === 0) {
		return [];
	}

	return cleanedOutput.split('\n').map(line => line.split('\t'));
}

function toSqliteUri(filePath: string): string {
	const fileUrl = pathToFileURL(filePath);
	return `${fileUrl.toString()}?mode=ro&immutable=1`;
}

function escapeSqlText(value: string): string {
	return value.replace(/'/g, "''");
}

function toReadableSqlError(error: unknown, databasePath: string): Error {
	if (!error || typeof error !== 'object') {
		return new Error(`Failed to read SQLite database: ${databasePath}`);
	}

	const errno = error as NodeJS.ErrnoException;
	if (errno.code === 'ENOENT') {
		return new Error('sqlite3 command was not found in PATH.');
	}

	if (typeof errno.message === 'string' && errno.message.length > 0) {
		return new Error(`SQLite query failed for ${databasePath}: ${errno.message}`);
	}

	return new Error(`SQLite query failed for ${databasePath}.`);
}

function fileExists(filePath: string): boolean {
	return fs.existsSync(filePath);
}
