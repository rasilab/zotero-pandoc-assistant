import * as vscode from 'vscode';
import * as path from 'path';
import { upsertBibliographyFile } from './bibliography';
import { getDefaultZoteroPaths, loadCslEntryForItem, loadSearchCandidates, validateZoteroPaths } from './zotero';

const INSERT_COMMAND = 'zoteroPandocAssistant.insertCitation';
const BIBLIOGRAPHY_FILE_NAME = 'bibliography.json';

export function activate(context: vscode.ExtensionContext) {
	const disposable = vscode.commands.registerCommand(INSERT_COMMAND, async () => {
		try {
			await insertCitation();
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			void vscode.window.showErrorMessage(`Zotero citation failed: ${message}`);
		}
	});

	context.subscriptions.push(disposable);
}

export function deactivate() {}

async function insertCitation(): Promise<void> {
	const editor = vscode.window.activeTextEditor;
	if (!editor || editor.document.languageId !== 'markdown') {
		throw new Error('Open a Markdown document before inserting a Zotero citation.');
	}

	if (editor.document.isUntitled) {
		throw new Error('Save the Markdown document to disk before updating bibliography.json.');
	}

	const zoteroPaths = getDefaultZoteroPaths();
	const missingPaths = validateZoteroPaths(zoteroPaths);
	if (missingPaths.length > 0) {
		throw new Error(`Missing Zotero database file(s): ${missingPaths.join(', ')}`);
	}

	const candidates = loadSearchCandidates(zoteroPaths);
	if (candidates.length === 0) {
		void vscode.window.showWarningMessage('No citekey-indexed Zotero items found. Items without Better BibTeX citekeys are skipped.');
		return;
	}

	const picked = await vscode.window.showQuickPick(
		candidates.map(candidate => ({
			label: candidate.citekey,
			description: [candidate.firstAuthor, candidate.year].filter(part => part.length > 0).join(' '),
			detail: candidate.title,
			candidate
		})),
		{
			matchOnDescription: true,
			matchOnDetail: true,
			placeHolder: 'Search Zotero by citekey, title, first author, or year'
		}
	);

	if (!picked) {
		return;
	}

	const cslEntry = loadCslEntryForItem(zoteroPaths, picked.candidate.itemID, picked.candidate.citekey);
	const bibliographyPath = path.join(path.dirname(editor.document.uri.fsPath), BIBLIOGRAPHY_FILE_NAME);
	await upsertBibliographyFile(bibliographyPath, cslEntry);

	const inserted = await editor.edit(editBuilder => {
		editBuilder.replace(editor.selection, `[@${picked.candidate.citekey}]`);
	});

	if (!inserted) {
		throw new Error('Could not insert citekey at the current cursor.');
	}

	void vscode.window.setStatusBarMessage(`Inserted [@${picked.candidate.citekey}] and updated ${BIBLIOGRAPHY_FILE_NAME}.`, 4000);
}
