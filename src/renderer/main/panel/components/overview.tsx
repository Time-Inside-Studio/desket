import { PageHeader } from '../../../shared/ui/page-layout';
import { useCompanionText } from '../../../shared/companion-text';
import { usePanelText } from '../../../shared/panel-text';
import { useTranslation } from 'react-i18next';
import { RecentEvents } from '../../panel-journal';
import { Button } from '../../../shared/ui/button';

export function Overview({ generic }: { generic: boolean }) {
  const __companionText = useCompanionText();
  const text = usePanelText();
  const { t } = useTranslation();
  return (
    <section id={'companion'} className="page platform-enter m-auto">
      <PageHeader title={t(($) => $['core-panel-overview'])} />
      <div className="companion-overview grid items-stretch gap-panel">
        <div className="hero relative flex overflow-hidden rounded-panel border border-border shadow-raised">
          <div className="hero-copy relative flex flex-col justify-center py-section pr-field pl-wide">
            <h2 id={'greeting'} />
            <p id={'hero-note'} />
          </div>
          <div className={'portrait relative flex-1 h-full overflow-hidden'}>
            <canvas
              id={'portrait'}
              className="absolute inset-0 h-full w-full"
              width={430}
              height={500}
              aria-label={__companionText(($) => $['companion-bunji-character-artwork'])}
            />
          </div>
        </div>
        <div className="stat-grid grid gap-row">
          <article>
            <div>
              <span>{__companionText(($) => $['companion-fullness'])}</span>
              <b id={'hunger-value'}>{'—'}</b>
            </div>
            <progress id={'hunger'} max={'100'} />
            <small>{__companionText(($) => $['companion-remember-to-eat-well-together'])}</small>
          </article>
          <article>
            <div>
              <span>{__companionText(($) => $['companion-energy'])}</span>
              <b id={'energy-value'}>{'—'}</b>
            </div>
            <progress id={'energy'} max={'100'} />
            <small>{__companionText(($) => $['companion-rest-matters-too'])}</small>
          </article>
          <article>
            <div>
              <span>{__companionText(($) => $['companion-cleanliness'])}</span>
              <b id={'cleanliness-value'}>{'—'}</b>
            </div>
            <progress id={'cleanliness'} max={'100'} />
          </article>
        </div>
      </div>
      <details
        id={'daily-actions'}
        className="daily-drawer my-panel rounded-panel border border-border bg-card text-card-foreground shadow-raised"
      >
        <summary>
          <span>
            <b>{__companionText(($) => $['companion-daily-interaction'])}</b>
            <small>{__companionText(($) => $['companion-have-something-to-eat-or-take-a-break-together'])}</small>
          </span>
          <span
            className={'drawer-indicator'}
            data-expand-label={__companionText(($) => $['companion-expand'])}
            data-collapse-label={__companionText(($) => $['companion-collapse'])}
            aria-hidden={'true'}
          />
        </summary>
        <div className="drawer-content px-panel pb-panel">
          <div className="action-grid grid gap-control border-t border-border pt-field">
            <Button variant="outline" className="h-auto min-h-field-control whitespace-normal" data-action={'pet'}>
              {__companionText(($) => $['companion-pat-head'])}
            </Button>
            <Button variant="outline" className="h-auto min-h-field-control whitespace-normal" data-action={'feed'}>
              {__companionText(($) => $['companion-eat-together'])}
            </Button>
            <Button variant="outline" className="h-auto min-h-field-control whitespace-normal" data-action={'play'}>
              {__companionText(($) => $['companion-move-around'])}
            </Button>
            <Button
              variant="outline"
              className="h-auto min-h-field-control whitespace-normal"
              data-action={'hug'}
              id={'hug-action'}
            >
              {__companionText(($) => $['companion-hug'])}
            </Button>
            <span id={'hug-status'} className="help" role={'status'} />
            <Button
              variant="outline"
              className="h-auto min-h-field-control whitespace-normal"
              data-action={'voice'}
              id={'voice-action'}
            >
              {__companionText(($) => $['companion-short-voice'])}
            </Button>
            <span id={'voice-status'} className="help" role={'status'} />
            <Button variant="outline" className="h-auto min-h-field-control whitespace-normal" data-action={'wine'}>
              {__companionText(($) => $['companion-drink-alcohol'])}
            </Button>
            <Button variant="outline" className="h-auto min-h-field-control whitespace-normal" data-action={'drink'}>
              {__companionText(($) => $['companion-have-a-drink'])}
            </Button>
            <Button variant="outline" className="h-auto min-h-field-control whitespace-normal" data-action={'groom'}>
              {__companionText(($) => $['companion-brush-fur'])}
            </Button>
            <Button variant="outline" className="h-auto min-h-field-control whitespace-normal" data-action={'massage'}>
              {__companionText(($) => $['companion-massage-muscles'])}
            </Button>
            <Button variant="outline" className="h-auto min-h-field-control whitespace-normal" data-action={'bath'}>
              {__companionText(($) => $['companion-take-a-bath'])}
            </Button>
            <Button
              variant="outline"
              className="h-auto min-h-field-control whitespace-normal"
              data-action={'rest'}
              id={'rest-action'}
            >
              {__companionText(($) => $['companion-take-a-break'])}
            </Button>
          </div>
        </div>
      </details>
      <div className="recent-heading flex items-center justify-between gap-control text-heading">
        <h2>{__companionText(($) => $['companion-recent-interactions'])}</h2>
        <Button variant="ghost" id={'all-events'}>
          {__companionText(($) => $['companion-all-records'])}
        </Button>
      </div>
      <RecentEvents />
      <p className="help" id={'relationship-summary'}>
        {generic
          ? text(($) => $['panel-interactions-follow-this-character-s-profile-and-companionship-preferences'])
          : '示例角色线结局后 · 主角已毕业，示例角色见过主角母亲，两人已交往并开始同居。'}
      </p>
    </section>
  );
}
