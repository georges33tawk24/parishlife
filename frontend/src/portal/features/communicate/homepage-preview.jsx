/* Purpose: a live sketch of the public homepage beside its editor (owner, 2 December 2026: "editing the platform homepage should show a
   live preview"). It draws the chosen sections in their order, in one language at a time (English, French or Arabic, right to left),
   from the draft as it is being typed: the opening, the announcement, the stories, about ParishLife and the join call. The parish
   directory and figures the real page shows come from the parishes themselves and are drawn as grey placeholders.
   Main member: HomepagePreview ({ content }). */
import { useState } from 'react';
import { t } from '../../../lib/i18n.js';

const LANGS = [
  ['en', 'EN', 'ltr'],
  ['fr', 'FR', 'ltr'],
  ['ar', 'ع', 'rtl']
];

const text = (block, lang) => block?.texts?.[lang] || {};
const Placeholder = ({ width = '60%' }) => <span className="hp-line" style={{ width }} aria-hidden="true" />;
const Empty = ({ children }) => <span className="hp-empty">{children}</span>;

function Block({ block, lang, kind }) {
  const x = text(block, lang);
  const missing = t('(no text yet)', '(لا نص بعد)');
  return (
    <section className={'hp-block hp-' + kind} data-preview-block={kind}>
      {kind === 'announcement' ? <span className="hp-tag">{t('Announcement', 'إعلان')}</span> : null}
      {kind === 'hero' ? (
        <h3 className="hp-hero-title">{x.title || <Empty>{missing}</Empty>}</h3>
      ) : (
        <h4>{x.title || <Empty>{missing}</Empty>}</h4>
      )}
      {x.body ? <p>{x.body}</p> : <Placeholder width="80%" />}
      {x.linkLabel ? <span className="hp-button">{x.linkLabel}</span> : null}
    </section>
  );
}

export function HomepagePreview({ content }) {
  const [lang, setLang] = useState(t('en', 'ar'));
  const dir = LANGS.find(l => l[0] === lang)?.[2] || 'ltr';
  return (
    <aside className="hp-preview" aria-label={t('Live preview', 'معاينة مباشرة')} data-homepage-preview="">
      <div className="hp-preview-head">
        <b>{t('Live preview', 'معاينة مباشرة')}</b>
        <span className="seg" role="group" aria-label={t('Preview language', 'لغة المعاينة')}>
          {LANGS.map(([code, label]) => (
            <button key={code} type="button" aria-pressed={lang === code} onClick={() => setLang(code)}>
              {label}
            </button>
          ))}
        </span>
      </div>
      <div className="hp-page" lang={lang} dir={dir}>
        <div className="hp-nav" aria-hidden="true">
          <b>ParishLife</b>
          <Placeholder width="30%" />
        </div>
        {content.order.length ? null : <p className="hp-none">{t('No section chosen yet.', 'لم يُختر أي قسم بعد.')}</p>}
        {content.order.map(key =>
          key === 'stories' ? (
            <section key={key} className="hp-block hp-stories" data-preview-block="stories">
              {content.stories.length ? (
                content.stories.map((story, i) => (
                  <article key={i} className="hp-story">
                    <span className="hp-photo" aria-hidden="true" />
                    <b>{text(story, lang).title || <Empty>{t('Story', 'قصة') + ' ' + (i + 1)}</Empty>}</b>
                    {text(story, lang).body ? <small>{text(story, lang).body}</small> : <Placeholder width="70%" />}
                  </article>
                ))
              ) : (
                <Empty>{t('No story yet.', 'لا قصة بعد.')}</Empty>
              )}
            </section>
          ) : (
            <Block key={key} block={content[key]} lang={lang} kind={key} />
          )
        )}
        <div className="hp-directory" aria-hidden="true">
          <span>{t('Parishes (from each parish)', 'الرعايا (من كل رعية)')}</span>
          <span className="hp-cards">
            <i />
            <i />
            <i />
          </span>
        </div>
      </div>
    </aside>
  );
}
