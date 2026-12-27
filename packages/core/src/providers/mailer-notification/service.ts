import type {
  ProviderSendNotificationDTO,
  ProviderSendNotificationResultsDTO,
} from "@medusajs/framework/types";
import { AbstractNotificationProviderService } from "@medusajs/framework/utils";
import {
  type BaseConfig,
  defaultSettings,
  type EmailTemplate,
  type StoreConfig,
  type StoreSettings,
  type TransactionalMailer,
  withSettings,
} from "@modulerjs/config";
import { languageOf } from "@modulerjs/languages";
import { EMAILS_MODULE } from "../../modules/emails";
import type EmailsModuleService from "../../modules/emails/service";
import type { EmailWords } from "../../modules/emails/service";
import { SETTINGS_MODULE } from "../../modules/settings";
import type SettingsModuleService from "../../modules/settings/service";
import { EmailComposer, type EmailOptions } from "../../services/emails/email-composer";
import { stableUuid } from "../../lib/subject";

export interface MailerNotificationOptions {
  config: BaseConfig;
  /** The design and the default words of the emails. */
  emails?: EmailOptions;
  /** Builds the mailer for the current name and addresses of the store. */
  createMailer: (config: StoreConfig) => TransactionalMailer;
}

/** What sends the emails with the current settings of the store. */
interface Installed {
  settings: StoreSettings;
  config: StoreConfig;
  mailer: TransactionalMailer;
  composer: EmailComposer;
}

/** Writes Medusa's email notifications, and sends them through the mailer the store chose. */
export default class MailerNotificationProvider extends AbstractNotificationProviderService {
  static override identifier = "mailer";
  readonly #settings: SettingsModuleService;
  readonly #texts: EmailsModuleService;
  readonly #options: MailerNotificationOptions;
  #built: Installed;

  /**
   * @param cradle The notification module's container, with access to the store's settings and texts.
   * @param options How to get the mailer, and how the emails look.
   */
  constructor(
    cradle: { [SETTINGS_MODULE]: SettingsModuleService; [EMAILS_MODULE]: EmailsModuleService },
    options: MailerNotificationOptions,
  ) {
    super();
    this.#settings = cradle[SETTINGS_MODULE];
    this.#texts = cradle[EMAILS_MODULE];
    this.#options = options;
    // A service that is not installed must stop the start, not the first email.
    this.#built = this.#build(defaultSettings());
  }

  /** @inheritdoc */
  override async send(
    notification: ProviderSendNotificationDTO,
  ): Promise<ProviderSendNotificationResultsDTO> {
    const { message_key, locale: language, draft, ...data } = (notification.data ?? {}) as Values;
    const messageId = stableUuid(`email:${message_key ?? crypto.randomUUID()}`);
    const template = notification.template as EmailTemplate;
    const locale = language ?? "en";
    const settings = await this.#settings.current();
    if (settings !== this.#built.settings) this.#built = this.#build(settings);
    const { config, mailer, composer } = this.#built;
    const words =
      draft ?? (await this.#texts.wordsFor(template, [...new Set([locale, languageOf(locale)])]));
    await mailer.send({
      messageId,
      template,
      from: {
        name: config.identity.name,
        address: config.email.fromAddress ?? config.identity.supportEmail,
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

  /** @param settings The settings of the store. @returns What uses them. */
  #build(settings: StoreSettings): Installed {
    const { createMailer, emails } = this.#options;
    const config = withSettings(this.#options.config, settings);
    return {
      settings,
      config,
      mailer: createMailer(config),
      composer: new EmailComposer(config, emails),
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
