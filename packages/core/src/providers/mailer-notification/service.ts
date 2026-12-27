import type {
  ProviderSendNotificationDTO,
  ProviderSendNotificationResultsDTO,
} from "@medusajs/framework/types";
import { AbstractNotificationProviderService } from "@medusajs/framework/utils";
import type { EmailTemplate, StoreConfig, TransactionalMailer } from "@modulerjs/config";
import { languageOf } from "@modulerjs/languages";
import { EMAILS_MODULE } from "../../modules/emails";
import type EmailsModuleService from "../../modules/emails/service";
import type { EmailWords } from "../../modules/emails/service";
import { SETTINGS_MODULE } from "../../modules/settings";
import type SettingsModuleService from "../../modules/settings/service";
import type { StoreState } from "../../modules/settings/service";
import { EmailComposer } from "../../services/emails/email-composer";
import type { ModuleRegistry } from "../../services/modules/module-registry";
import { chooseTheme, type StoreTheme } from "../../services/themes/themes";
import { stableUuid } from "../../lib/subject";

export interface MailerNotificationOptions {
  /** The modules of the store. One of the emails sends them. */
  modules: ModuleRegistry;
  /** The themes of the store, which draw its emails. */
  themes?: Readonly<Record<string, StoreTheme>>;
}

/** What sends the emails, with what the operators decided. */
interface Installed {
  state: StoreState;
  config: StoreConfig;
  /** Null when no email module is turned on. */
  mailer: TransactionalMailer | null;
  composer: EmailComposer;
}

/**
 * Writes Medusa's email notifications, and sends them with the email module that is turned on.
 * Without any, as in a new store, Medusa only records them.
 */
export default class MailerNotificationProvider extends AbstractNotificationProviderService {
  static override identifier = "mailer";
  readonly #settings: SettingsModuleService;
  readonly #texts: EmailsModuleService;
  readonly #options: MailerNotificationOptions;
  #built: Installed | null = null;

  /**
   * @param cradle The notification module's container, with access to the store's settings and texts.
   * @param options What sends the emails, and how they look.
   */
  constructor(
    cradle: { [SETTINGS_MODULE]: SettingsModuleService; [EMAILS_MODULE]: EmailsModuleService },
    options: MailerNotificationOptions,
  ) {
    super();
    this.#settings = cradle[SETTINGS_MODULE];
    this.#texts = cradle[EMAILS_MODULE];
    this.#options = options;
  }

  /** @inheritdoc */
  override async send(
    notification: ProviderSendNotificationDTO,
  ): Promise<ProviderSendNotificationResultsDTO> {
    const { message_key, locale: language, draft, ...data } = (notification.data ?? {}) as Values;
    const messageId = stableUuid(`email:${message_key ?? crypto.randomUUID()}`);
    const state = await this.#settings.current();
    if (this.#built?.state !== state) this.#built = this.#build(state);
    const { config, mailer, composer } = this.#built;
    if (!mailer) return { id: messageId };
    const template = notification.template as EmailTemplate;
    const locale = language ?? "en";
    const words =
      draft ?? (await this.#texts.wordsFor(template, [...new Set([locale, languageOf(locale)])]));
    await mailer.send({
      messageId,
      template,
      from: {
        name: config.identity.name,
        address: config.emails.fromAddress ?? config.identity.supportEmail,
      },
      to: notification.to,
      locale,
      ...composer.compose({ template, locale, data }, words),
      ...(notification.attachments?.length && {
        attachments: notification.attachments.map((file) => ({
          filename: file.filename,
          contentType: file.content_type ?? "application/octet-stream",
          content: file.content,
        })),
      }),
    });
    return { id: messageId };
  }

  /** @param state What the operators decided. @returns What sends the emails with it. */
  #build(state: StoreState): Installed {
    const { modules, themes } = this.#options;
    const { config } = modules.config(state);
    return {
      state,
      config,
      mailer: modules.buildActive("email", { state, config }),
      composer: new EmailComposer(config, chooseTheme(themes, config.theme).emailLayout),
    };
  }
}

/** What `Emails` puts in a notification: how to write the email, and its values. */
interface Values extends Record<string, unknown> {
  message_key?: string;
  locale?: string;
  /** The words of a test, which are not saved. */
  draft?: EmailWords;
}
