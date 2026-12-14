/**
 * assistant.service.ts — conversația cu asistentul „Pușculița AI”.
 *
 * Pentru fiecare întrebare:
 *  1. adunăm contextul financiar al familiei (logic/advisor.ts → buildContext);
 *  2. încercăm modelul Gemini prin Firebase AI Logic (gratuit pe planul Spark), trimițând
 *     instrucțiunile + un rezumat cu sume agregate (fără e-mailuri sau descrieri de tranzacții);
 *  3. dacă Gemini nu răspunde (fără internet, limită, neconfigurat), răspunde motorul local;
 *  4. salvăm întrebarea și răspunsul în istoricul personal: users/{uid}/chat.
 */
import { Injectable, inject, signal } from '@angular/core';
// SDK-ul AI e importat doar aici, deci se descarcă doar când se deschide pagina Asistent.
import { GoogleAIBackend, getAI, getGenerativeModel, type Content } from 'firebase/ai';
import { collection, doc, getDocs, limit, onSnapshot, orderBy, query, writeBatch, type Unsubscribe } from 'firebase/firestore';
import { SYSTEM_PROMPT, buildContext, localAnswer, snapshotForLLM } from '../logic/advisor';
import { AuthService } from './auth.service';
import { DataService } from './data.service';
import { GEMINI_MODEL } from './firebase.config';
import { USING_EMULATORS, app, db } from './firebase';
import type { ChatMessage } from './models';

export interface ChatReply {
  reply: string;
  source: 'gemini' | 'local';
  notice?: string; // explicație afișată când am trecut pe motorul local
}

@Injectable({ providedIn: 'root' })
export class AssistantService {
  private readonly auth = inject(AuthService);
  private readonly data = inject(DataService);

  /** Istoricul conversației (ultimele 50 de mesaje), primit în timp real. */
  readonly history = signal<ChatMessage[]>([]);
  private stop: Unsubscribe | null = null;
  private watchedUid: string | null = null;

  /** Gemini se poate folosi doar cu un proiect Firebase real (nu cu emulatoarele locale). */
  get mode(): { mode: 'gemini' | 'local'; model: string | null } {
    return USING_EMULATORS ? { mode: 'local', model: null } : { mode: 'gemini', model: GEMINI_MODEL };
  }

  /** Colecția cu mesajele utilizatorului curent. */
  private chatCol() {
    return collection(db, 'users', this.auth.user()!.id, 'chat');
  }

  /** Începe să asculte istoricul (apelat de pagina Asistent). */
  watchHistory(): void {
    const uid = this.auth.user()?.id ?? null;
    if (!uid || uid === this.watchedUid) return;
    this.stop?.();
    this.watchedUid = uid;
    const q = query(this.chatCol(), orderBy('created_at', 'desc'), limit(50));
    this.stop = onSnapshot(q, (snap) => {
      const msgs = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }));
      this.history.set(msgs.reverse()); // le afișăm de la cel mai vechi la cel mai nou
    });
  }

  /** Trimite o întrebare și întoarce răspunsul (de la Gemini sau de la motorul local). */
  async ask(message: string, month: string): Promise<ChatReply> {
    const household = this.auth.household();
    const ctx = buildContext(this.data.finData(), { name: household?.name ?? 'Familia', currency: household?.currency ?? 'RON' }, month);
    const past = this.history().slice(-12); // ultimele 12 mesaje dau context conversației

    let reply: string | null = null;
    let source: ChatReply['source'] = 'local';
    let notice: string | undefined;
    if (this.mode.mode === 'gemini' && navigator.onLine) {
      try {
        reply = await this.askGemini(JSON.stringify(snapshotForLLM(ctx)), past, message);
        if (reply) source = 'gemini';
        else notice = 'Modelul nu a oferit un răspuns; am răspuns cu motorul local.';
      } catch (err) {
        console.error('[AI] Gemini indisponibil:', err);
        notice = 'Asistentul Gemini nu a putut fi contactat; am răspuns cu motorul local de analiză.';
      }
    } else if (this.mode.mode === 'gemini') {
      notice = 'Sunteți offline; am răspuns cu motorul local de analiză.';
    }
    reply ??= localAnswer(ctx, message);

    // Salvăm ambele mesaje deodată (created_at diferit, ca ordinea să fie sigură).
    const now = Date.now();
    const batch = writeBatch(db);
    batch.set(doc(this.chatCol()), { role: 'user', content: message, source: null, created_at: now });
    batch.set(doc(this.chatCol()), { role: 'assistant', content: reply, source, created_at: now + 1 });
    batch.commit().catch((err) => console.error('[Firestore] istoric:', err));
    return { reply, source, notice };
  }

  /** Cererea către Gemini: instrucțiunile + datele familiei + conversația de până acum. */
  private async askGemini(snapshot: string, past: ChatMessage[], message: string): Promise<string | null> {
    // Gemini prin „Gemini Developer API” — varianta disponibilă pe planul gratuit Spark.
    const ai = getAI(app, { backend: new GoogleAIBackend() });
    const model = getGenerativeModel(ai, {
      model: GEMINI_MODEL,
      systemInstruction: `${SYSTEM_PROMPT}\n\nDatele financiare actuale ale familiei (JSON):\n${snapshot}`,
    });
    // Gemini numește asistentul „model”; istoricul trebuie să înceapă cu un mesaj al utilizatorului.
    const history: Content[] = past.map((m) => ({ role: m.role === 'user' ? 'user' : 'model', parts: [{ type: 'text', text: m.content }] }));
    while (history.length > 0 && history[0].role !== 'user') history.shift();
    const chat = model.startChat({ history });
    const result = await chat.sendMessage(message);
    return result.response.text().trim() || null;
  }

  /** Șterge tot istoricul conversației utilizatorului. */
  async clearHistory(): Promise<void> {
    this.history.set([]); // ecranul se golește imediat, fără să așteptăm serverul
    const snap = await getDocs(this.chatCol());
    // Câte 400 de ștergeri pe lot (Firestore acceptă maximum 500 de operații într-un lot).
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }
}
