import { useTranslation } from '../../i18n';

/** Read-only Mealie meal. It is not a button and it does not open the editor. */
export function MealieMealRow({ name, url }: { name: string; url?: string }) {
  const { t } = useTranslation();
  return (
    <div className="meals-mealie">
      <span className="meals-mealie-badge">{t('meals.mealieBadge')}</span>
      <span className="meals-mealie-name">{name}</span>
      {url ? (
        <a className="meals-mealie-link" href={url} target="_blank" rel="noopener noreferrer">
          {t('meals.openInMealie')}
        </a>
      ) : null}
    </div>
  );
}
