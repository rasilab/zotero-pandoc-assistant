import * as assert from 'assert';
import * as vscode from 'vscode';
import { upsertCslArray } from '../../bibliography';
import { buildCslEntry, parseYear } from '../../zotero';

suite('Extension Test Suite', () => {
	vscode.window.showInformationMessage('Start all tests.');

	test('parseYear extracts 4-digit year', () => {
		assert.strictEqual(parseYear('2021-09-03'), 2021);
		assert.strictEqual(parseYear('Spring 2018'), 2018);
		assert.strictEqual(parseYear('n.d.'), undefined);
	});

	test('buildCslEntry maps fields and creators', () => {
		const fields = new Map<string, string>([
			['title', 'My Title'],
			['date', '2020-01-01'],
			['publicationTitle', 'Journal Name'],
			['DOI', '10.1000/example'],
			['url', 'https://example.org'],
			['PMID', '12345678'],
			['PMCID', 'PMC123456']
		]);
		const creators = [
			{ firstName: 'Ada', lastName: 'Lovelace', fieldMode: 0, creatorType: 'author', orderIndex: 0 }
		];

		const entry = buildCslEntry('Lovelace2020', 'journalArticle', fields, creators);

		assert.strictEqual(entry.id, 'Lovelace2020');
		assert.strictEqual(entry.type, 'article-journal');
		assert.strictEqual(entry.title, 'My Title');
		assert.deepStrictEqual(entry.author, [{ family: 'Lovelace', given: 'Ada' }]);
		const expectedIssued: Record<string, number[][]> = {};
		expectedIssued['date-parts'] = [[2020]];
		assert.deepStrictEqual(entry.issued, expectedIssued);
		assert.strictEqual(entry.DOI, '10.1000/example');
		assert.strictEqual(entry.URL, 'https://example.org');
		assert.strictEqual(entry['container-title'], 'Journal Name');
		assert.strictEqual(entry.PMID, '12345678');
		assert.strictEqual(entry.PMCID, 'PMC123456');
	});

	test('buildCslEntry reads PMID and PMCID from extra field fallback', () => {
		const fields = new Map<string, string>([
			['title', 'My Title'],
			['extra', 'PMID: 87654321\nPMCID: PMC654321']
		]);
		const creators = [
			{ firstName: 'Ada', lastName: 'Lovelace', fieldMode: 0, creatorType: 'author', orderIndex: 0 }
		];

		const entry = buildCslEntry('Lovelace2021', 'journalArticle', fields, creators);

		assert.strictEqual(entry.PMID, '87654321');
		assert.strictEqual(entry.PMCID, 'PMC654321');
	});

	test('upsertCslArray replaces existing id and appends new id', () => {
		const entries = [{ id: 'KeyA', title: 'Old' }, { id: 'KeyB', title: 'Keep' }];
		const replaced = upsertCslArray(entries, { id: 'KeyA', title: 'New' });
		const appended = upsertCslArray(replaced, { id: 'KeyC', title: 'Added' });

		assert.strictEqual(replaced.length, 2);
		assert.deepStrictEqual(replaced[0], { id: 'KeyA', title: 'New' });
		assert.deepStrictEqual(replaced[1], { id: 'KeyB', title: 'Keep' });
		assert.strictEqual(appended.length, 3);
		assert.deepStrictEqual(appended[2], { id: 'KeyC', title: 'Added' });
	});
});
