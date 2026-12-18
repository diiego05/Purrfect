import { useLanguage } from '../context/LanguageContext';
import { pages, type InfoPath } from './infoContent';
import './InfoPage.css';

export function InfoPage({ path }: { path: InfoPath }) {
  const { language, t } = useLanguage();
  const page = pages[path];
  const contact = path === '/support' || path === '/privacy';
  return (
    <article className="purr-info">
      <h1>{t(page.title)}</h1>
      {page[language].map(([heading, body]) => (
        <section key={heading}>
          <h2>{heading}</h2>
          <p>{body}</p>
        </section>
      ))}
      <a href={contact ? 'mailto:support@purrfect.com' : '/search'}>
        {contact
          ? 'support@purrfect.com'
          : language === 'vi'
            ? 'Khám phá khóa học →'
            : 'Explore courses →'}
      </a>
    </article>
  );
}
