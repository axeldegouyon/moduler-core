import {
  defineModule,
  type InstalledModule,
  type TransactionalMailer,
  type TransactionalMessage,
  z,
} from "@moduler/contracts";

/** A mailbox that receives every email of a store, whoever it is for. */
export class Inbox implements TransactionalMailer {
  /** What arrived, the first one first. */
  readonly messages: TransactionalMessage[] = [];
  /** Refuses every email, to see what the store does then. */
  isDown = false;

  /** @inheritdoc */
  async send(message: TransactionalMessage): Promise<void> {
    if (this.isDown) throw new Error("The mailbox does not answer");
    this.messages.push(message);
  }

  /** @param template An email. @returns The names of the files that came with it. */
  filesOf(template: string): string[] {
    const all = this.messages.filter((message) => message.template === template);
    return all.flatMap(({ attachments = [] }) => attachments.map(({ filename }) => filename));
  }

  /** @returns It, as a module of a store. */
  get module(): InstalledModule {
    return {
      definition: defineModule({
        ...{ family: "email", name: "inbox", title: "Inbox", settings: z.strictObject({}) },
      }) as unknown as InstalledModule["definition"],
      create: () => this,
    };
  }
}
