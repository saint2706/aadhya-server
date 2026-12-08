import { Injectable, NotFoundException } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { mapUiLocaleToLensLanguage, LensLanguageCode } from './dto/lens-assessment.dto';
import { InstrumentSeed, LocalizedText } from './types/instrument';

export interface LocalizedInstrumentResponse {
  instrument: InstrumentSeed['instrument'];
  language: LensLanguageCode;
  requestedLocale: string;
  domains: Array<{
    code: InstrumentSeed['domains'][number]['code'];
    name: string;
  }>;
  responseScale: Array<{
    code: InstrumentSeed['responseScale'][number]['code'];
    points: number;
    label: string;
  }>;
  bands: InstrumentSeed['bands'];
  items: Array<{
    itemKey: string;
    domainCode: InstrumentSeed['items'][number]['domainCode'];
    ebaAnchor: InstrumentSeed['items'][number]['ebaAnchor'];
    displayOrder: number;
    text: string;
  }>;
}

function resolveLocalized(text: LocalizedText | string, lang: LensLanguageCode): string {
  if (typeof text === 'string') {
    return text;
  }
  return text[lang] || text.en;
}

@Injectable()
export class LensSeedService {
  private cachedSeed: InstrumentSeed | null = null;

  private loadSeed(): InstrumentSeed {
    if (this.cachedSeed) {
      return this.cachedSeed;
    }

    const possiblePaths = [
      path.join(__dirname, '../data/lens-questionnaire-seed.json'),
      path.join(process.cwd(), 'src/data/lens-questionnaire-seed.json'),
      path.join(process.cwd(), 'dist/data/lens-questionnaire-seed.json'),
    ];

    const filePath = possiblePaths.find((candidate) => fs.existsSync(candidate));
    if (!filePath) {
      throw new Error('Could not find lens-questionnaire-seed.json');
    }

    const raw = fs.readFileSync(filePath, 'utf-8');
    this.cachedSeed = JSON.parse(raw) as InstrumentSeed;
    return this.cachedSeed;
  }

  getInstrumentSeed(instrumentCode: string): InstrumentSeed {
    const seed = this.loadSeed();
    const normalized = instrumentCode.trim().toUpperCase();
    if (normalized !== seed.instrument.code.toUpperCase()) {
      throw new NotFoundException(`Lens instrument ${instrumentCode} not found`);
    }
    return seed;
  }

  getLocalizedInstrument(instrumentCode: string, uiLang?: string): LocalizedInstrumentResponse {
    const seed = this.getInstrumentSeed(instrumentCode);
    const language = mapUiLocaleToLensLanguage(uiLang);

    return {
      instrument: seed.instrument,
      language,
      requestedLocale: uiLang ?? 'en',
      domains: seed.domains.map((domain) => ({
        code: domain.code,
        name: resolveLocalized(domain.name, language),
      })),
      responseScale: seed.responseScale.map((entry) => ({
        code: entry.code,
        points: entry.points,
        label: resolveLocalized(entry.label, language),
      })),
      bands: seed.bands,
      items: seed.items
        .slice()
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((item) => ({
          itemKey: item.itemKey,
          domainCode: item.domainCode,
          ebaAnchor: item.ebaAnchor ?? null,
          displayOrder: item.displayOrder,
          text: resolveLocalized(item.text, language),
        })),
    };
  }
}
