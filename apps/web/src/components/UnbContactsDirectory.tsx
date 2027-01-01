import { ExternalLink, Mail, Phone } from 'lucide-react';

import { Card } from '#/components/ui/card';
import { UNB_CONTACTS } from '#/lib/unb-contacts';

const phoneHref = (phone: string) => `tel:+55${phone.replace(/\D/g, '')}`;

export function UnbContactsDirectory() {
    return (
        <section aria-label="Contatos oficiais por unidade" className="flex flex-col gap-2">
            <div className="px-1">
                <h2 className="text-sm font-semibold text-foreground">
                    Contatos oficiais por unidade
                </h2>
                <p className="text-xs text-muted-foreground">
                    Só canais institucionais públicos. Podem mudar: confirme no site oficial de cada
                    setor.
                </p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {UNB_CONTACTS.map((contact) => (
                    <Card key={contact.unit} size="sm" className="gap-1.5 px-4 text-xs">
                        <p className="text-sm font-semibold text-foreground">{contact.unit}</p>
                        <p className="text-muted-foreground">{contact.description}</p>
                        <ul className="flex flex-col">
                            {contact.emails.map((email) => (
                                <li key={email}>
                                    <a
                                        href={`mailto:${email}`}
                                        className="inline-flex min-h-7 items-center gap-1.5 break-all text-primary hover:underline"
                                    >
                                        <Mail className="size-3.5 shrink-0" aria-hidden="true" />
                                        {email}
                                    </a>
                                </li>
                            ))}
                            {contact.phones.map((phone) => (
                                <li key={phone}>
                                    <a
                                        href={phoneHref(phone)}
                                        className="inline-flex min-h-7 items-center gap-1.5 text-primary tabular-nums hover:underline"
                                    >
                                        <Phone className="size-3.5 shrink-0" aria-hidden="true" />
                                        {phone}
                                    </a>
                                </li>
                            ))}
                        </ul>
                        <a
                            href={contact.source}
                            target="_blank"
                            rel="noopener noreferrer"
                            referrerPolicy="no-referrer"
                            className="inline-flex min-h-7 items-center gap-1 self-start text-[11px] text-muted-foreground underline underline-offset-4"
                        >
                            Fonte oficial
                            <ExternalLink className="size-3" aria-hidden="true" />
                        </a>
                    </Card>
                ))}
            </div>
        </section>
    );
}
