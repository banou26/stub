import { useId, useMemo, useState } from 'preact/hooks'
import { useIntl } from 'react-intl'

import { automaticLanguage, OFFERED, pickLanguage, readPickedLanguage } from '../../i18n'
import { setTitlePreference } from '../../utils/title-preference'
import { useTitlePreference } from '../../utils/use-title-preference'

/**
 * `tag`'s name in `locale`, its own by default, as a menu row writes it: CLDR names a language as written mid-sentence
 * (`français`), and a menu starts it with a capital, as CLDR's uiListOrMenu context does for these languages.
 */
export const languageName = (tag: string, locale = tag) => {
  const name = new Intl.DisplayNames([locale], { type: 'language' }).of(tag) ?? tag
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1)
}

/**
 * The language stub's text is shown in: Automatic, naming the language the browser's give, then each offered one in
 * its own name. A pick reloads the tab once `saved` (the FKN account's settings step) settles.
 */
export const LanguageSection = ({ saved, reload = () => location.reload() }: { saved: () => Promise<unknown>, reload?: () => void }) => {
  const intl = useIntl()
  const label = useId()
  const field = useId()
  const titles = useId()
  const preference = useTitlePreference()
  const [picking, setPicking] = useState(false)
  const byName = useMemo(() => {
    const { compare } = new Intl.Collator(intl.locale)
    return OFFERED.map(tag => ({ tag, name: languageName(tag) })).sort((a, b) => compare(a.name, b.name))
  }, [intl])
  const automatic = automaticLanguage()
  return (
    <div className="rows">
      <div className="row" data-setting="language">
        <div className="head">
          <h3><label id={label} for={field}>{intl.formatMessage({ id: 'Interface', defaultMessage: 'Interface' })}</label></h3>
        </div>
        <select
          id={field}
          aria-labelledby={`${label} settings-section-title`}
          value={readPickedLanguage() ?? ''}
          disabled={picking}
          onChange={event => {
            setPicking(true)
            void pickLanguage(event.currentTarget.value || undefined, { saved, reload })
          }}
        >
          <option value="">{intl.formatMessage({ id: 'Automatic ({language})', defaultMessage: 'Automatic ({language})' }, { language: languageName(automatic) })}</option>
          {byName.map(({ tag, name }) => <option key={tag} value={tag} lang={tag}>{name}</option>)}
        </select>
      </div>
      <div className="row" data-setting="title-language">
        <div className="head">
          <h3><label for={titles}>{intl.formatMessage({ id: 'Title language', defaultMessage: 'Title language' })}</label></h3>
        </div>
        <select id={titles} value={preference} disabled={picking} onChange={event => setTitlePreference(event.currentTarget.value)}>
          <option value="">{intl.formatMessage({ id: 'Automatic', defaultMessage: 'Automatic' })}</option>
          <option value="en">{languageName('en', intl.locale)}</option>
          <option value="jp-en">{intl.formatMessage({ id: 'Romaji', defaultMessage: 'Romaji' })}</option>
          <option value="jp">{intl.formatMessage({ id: 'Native#media title in its original script', defaultMessage: 'Native', description: 'media title in its original script' })}</option>
        </select>
      </div>
    </div>
  )
}
