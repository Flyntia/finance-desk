/** A current product document of the firm (never a client document), as given to the assistant. */
export interface SourceDoc {
  documentId: string;
  productId: string;
  productName: string;
  filename: string;
  documentDate: string | null;
  pages: { page: number; text: string }[];
  verified: { label: string; value: string; page: number | null }[];
}

export interface Citation {
  documentId: string;
  productName: string;
  filename: string;
  documentDate: string | null;
  /** Page of the document, or null when the cited text is the list of facts verified by the analyst. */
  page: number | null;
  verified: boolean;
  quoted: string;
}

export interface AnswerPart { text: string; citations: Citation[] }

export interface ProviderResult {
  status: "answered" | "refused";
  parts: AnswerPart[];
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/** Interchangeable AI provider: it receives only the question and the selected product documents. */
export interface AssistantProvider {
  readonly name: string;
  readonly model: string;
  answer(question: string, sources: readonly SourceDoc[]): Promise<ProviderResult>;
}
