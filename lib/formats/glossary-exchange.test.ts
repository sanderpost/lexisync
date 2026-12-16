import { describe, expect, it } from 'vitest';
import { parseGlossaryCsv, serializeGlossaryCsv } from './glossary-csv';
import { parseGlossaryTbx, serializeGlossaryTbx, kindFromStatus } from './glossary-tbx';
import { FormatParseError } from './types';

describe('glossary CSV', () => {
  it('reads the columns, aliases, semicolon delimiter and booleans', () => {
    const csv = [
      'Source;Language;Target;Kind;Case sensitive;Notes;Enabled',
      'Save;nl;Opslaan;required;yes;"Met; puntkomma";true',
      'Click;nl_BE;Klik;;nee;;nee',
      'foo;;bar;forbidden;;;',
      'Bad;nl;X;maybe;;;',
      ';nl;Y;;;;',
      'NoTarget;nl;;required;;;',
    ].join('\n');
    const { terms, warnings } = parseGlossaryCsv(csv);
    expect(terms).toEqual([
      {
        sourceTerm: 'Save',
        languageCode: 'nl',
        targetTerm: 'Opslaan',
        kind: 'required',
        caseSensitive: true,
        notes: 'Met; puntkomma',
        enabled: true,
      },
      {
        sourceTerm: 'Click',
        languageCode: 'nl_BE',
        targetTerm: 'Klik',
        kind: 'preferred',
        caseSensitive: false,
        notes: '',
        enabled: false,
      },
      {
        sourceTerm: 'foo',
        languageCode: '',
        targetTerm: '',
        kind: 'forbidden',
        caseSensitive: false,
        notes: '',
        enabled: true,
      },
    ]);
    expect(warnings.map((w) => w.code)).toEqual(['bad_kind', 'missing_source', 'missing_target']);
  });

  it('needs a sourceTerm column and refuses too many rows', () => {
    expect(() => parseGlossaryCsv('a,b\n1,2')).toThrow(FormatParseError);
    expect(() => parseGlossaryCsv('sourceTerm,targetTerm\n"a,b')).toThrow(/unterminated/);
    expect(() =>
      parseGlossaryCsv('sourceTerm,targetTerm\na,b\nc,d\ne,f', { maxEntries: 2 }),
    ).toThrow(/more than 2/);
  });

  it('round-trips through export and quotes cells', () => {
    const terms = [
      {
        sourceTerm: 'Say "hi", now',
        languageCode: 'nl',
        targetTerm: 'Zeg "hoi"',
        kind: 'required' as const,
        caseSensitive: true,
        notes: 'line\nbreak',
        enabled: false,
      },
    ];
    const csv = serializeGlossaryCsv(terms);
    expect(csv.split('\n')[0]).toBe(
      'sourceTerm,languageCode,targetTerm,kind,caseSensitive,notes,enabled',
    );
    expect(parseGlossaryCsv(csv).terms).toEqual(terms);
  });

  it('keeps spreadsheet formulas from running', () => {
    const csv = serializeGlossaryCsv([
      {
        sourceTerm: '=1+1',
        languageCode: '',
        targetTerm: 'x',
        kind: 'preferred',
        caseSensitive: false,
        notes: '',
        enabled: true,
      },
    ]);
    expect(csv).toContain("'=1+1");
  });
});

describe('glossary TBX', () => {
  const ctx = { sourceLanguage: 'en' };

  it('reads termEntry/langSec/termSec and administrativeStatus', () => {
    const tbx = `<?xml version="1.0"?>
<martif type="TBX"><text><body>
<termEntry id="1">
  <langSec xml:lang="en"><termSec><term>Save</term></termSec></langSec>
  <langSec xml:lang="nl"><termSec><term>Opslaan</term><termNote type="administrativeStatus">preferredTerm-admn-sts</termNote></termSec></langSec>
  <langSec xml:lang="de"><termSec><term>Speichern</term></termSec></langSec>
</termEntry>
<termEntry id="2">
  <langSec xml:lang="en"><termSec><term>Click</term></termSec></langSec>
  <langSec xml:lang="nl"><termSec><term>Klikken</term><termNote type="administrativeStatus">deprecatedTerm-admn-sts</termNote></termSec></langSec>
</termEntry>
<termEntry id="3">
  <langSec xml:lang="nl"><termSec><term>verboden</term><termNote type="administrativeStatus">forbiddenTerm-admn-sts</termNote></termSec></langSec>
</termEntry>
</body></text></martif>`;
    const { terms } = parseGlossaryTbx(tbx, ctx);
    expect(terms).toEqual([
      expect.objectContaining({
        sourceTerm: 'Save',
        languageCode: 'nl',
        targetTerm: 'Opslaan',
        kind: 'preferred',
      }),
      expect.objectContaining({
        sourceTerm: 'Save',
        languageCode: 'de',
        targetTerm: 'Speichern',
        kind: 'preferred',
      }),
      expect.objectContaining({
        sourceTerm: 'Klikken',
        languageCode: 'nl',
        targetTerm: '',
        kind: 'forbidden',
      }),
      expect.objectContaining({ sourceTerm: 'verboden', languageCode: 'nl', kind: 'forbidden' }),
    ]);
  });

  it('maps administrativeStatus values', () => {
    expect(kindFromStatus('forbiddenTerm-admn-sts')).toBe('forbidden');
    expect(kindFromStatus('supersededTerm-admn-sts')).toBe('forbidden');
    expect(kindFromStatus('admittedTerm-admn-sts')).toBe('preferred');
    expect(kindFromStatus('preferredTerm-admn-sts')).toBe('preferred');
    expect(kindFromStatus('legalTerm-admn-sts')).toBe('required');
    expect(kindFromStatus('')).toBeNull();
  });

  it('reads TBX-Core langSet/tig and refuses a document type', () => {
    const tbx =
      '<tbx><text><body><conceptEntry><langSet xml:lang="en"><tig><term>File</term></tig></langSet><langSet xml:lang="nl"><tig><term>Bestand</term></tig></langSet></conceptEntry></body></text></tbx>';
    expect(parseGlossaryTbx(tbx, ctx).terms[0]).toMatchObject({
      sourceTerm: 'File',
      languageCode: 'nl',
      targetTerm: 'Bestand',
    });
    expect(() => parseGlossaryTbx('<!DOCTYPE tbx [<!ENTITY a "b">]><tbx/>', ctx)).toThrow(
      FormatParseError,
    );
    expect(() => parseGlossaryTbx('<tmx/>', ctx)).toThrow(/no tbx root/);
  });

  it('round-trips LexiSync fields, all-language terms and forbidden terms', () => {
    const terms = [
      {
        sourceTerm: 'Save',
        languageCode: 'nl',
        targetTerm: 'Opslaan',
        kind: 'required' as const,
        caseSensitive: true,
        notes: 'n & <x>',
        enabled: false,
      },
      {
        sourceTerm: 'All',
        languageCode: '',
        targetTerm: 'Alle',
        kind: 'preferred' as const,
        caseSensitive: false,
        notes: '',
        enabled: true,
      },
      {
        sourceTerm: 'bad',
        languageCode: 'de',
        targetTerm: '',
        kind: 'forbidden' as const,
        caseSensitive: false,
        notes: '',
        enabled: true,
      },
      {
        sourceTerm: 'worse',
        languageCode: '',
        targetTerm: '',
        kind: 'forbidden' as const,
        caseSensitive: false,
        notes: '',
        enabled: true,
      },
    ];
    const xml = serializeGlossaryTbx(terms, ctx);
    expect(xml).toContain('<termEntry');
    expect(xml).not.toContain('<!DOCTYPE');
    const back = parseGlossaryTbx(xml, ctx);
    const byName = Object.fromEntries(back.terms.map((t) => [t.sourceTerm, t]));
    for (const t of terms) expect(byName[t.sourceTerm]).toEqual(t);
    expect(back.warnings).toEqual([]);
  });
});
