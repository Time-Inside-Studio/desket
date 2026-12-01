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
      <header>
        <h1>{t(($) => $['core-panel-overview'])}</h1>
      </header>
      <div className={'companion-overview grid items-stretch grid-cols-[minmax(0,1fr)_280px] gap-[18px]'}>
        <div
          className={
            'hero game-frame relative flex min-h-[248px] h-[248px] overflow-hidden border border-border rounded-[5px] bg-card shadow-none'
          }
        >
          <div className={'hero-copy relative z-[1] w-[54%] p-[23px_27px]'}>
            <h2 id={'greeting'} />
            <p id={'hero-note'} />
          </div>
          <div className={'portrait relative flex-1 h-full overflow-hidden'}>
            <div
              className={
                'halo absolute w-[245px] h-[245px] left-[50%] top-[35px] -translate-x-1/2 border border-border rounded-[50%]'
              }
            />
            <canvas
              id={'portrait'}
              className="absolute inset-0 h-full w-full"
              width={430}
              height={500}
              aria-label={__companionText(($) => $['companion-bunji-character-artwork'])}
            />
            <span
              className={
                'portrait-label absolute tracking-[2px] text-foreground bottom-[8px] right-[20px] [font:10px_Segoe_UI,sans-serif]'
              }
            >
              {'BUNJI / 示例角色'}
            </span>
          </div>
        </div>
        <div className={'stat-grid grid grid-cols-[repeat(3,1fr)] gap-[12px] m-[15px_0_20px]'}>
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
      <details id={'daily-actions'} className={'daily-drawer'}>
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
        <div className={'drawer-content'}>
          <div className={'action-grid grid grid-cols-[repeat(5,1fr)] gap-[8px] mt-[15px]'}>
            <Button variant="ghost" data-action={'pet'}>
              {__companionText(($) => $['companion-pat-head'])}
            </Button>
            <Button variant="ghost" data-action={'feed'}>
              {__companionText(($) => $['companion-eat-together'])}
            </Button>
            <Button variant="ghost" data-action={'play'}>
              {__companionText(($) => $['companion-move-around'])}
            </Button>
            <Button variant="ghost" data-action={'hug'} id={'hug-action'}>
              {__companionText(($) => $['companion-hug'])}
            </Button>
            <span
              id={'hug-status'}
              className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
              role={'status'}
            />
            <Button variant="ghost" data-action={'voice'} id={'voice-action'}>
              {__companionText(($) => $['companion-short-voice'])}
            </Button>
            <span
              id={'voice-status'}
              className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
              role={'status'}
            />
            <Button variant="ghost" data-action={'wine'}>
              {__companionText(($) => $['companion-drink-alcohol'])}
            </Button>
            <Button variant="ghost" data-action={'drink'}>
              {__companionText(($) => $['companion-have-a-drink'])}
            </Button>
            <Button variant="ghost" data-action={'groom'}>
              {__companionText(($) => $['companion-brush-fur'])}
            </Button>
            <Button variant="ghost" data-action={'massage'}>
              {__companionText(($) => $['companion-massage-muscles'])}
            </Button>
            <Button variant="ghost" data-action={'bath'}>
              {__companionText(($) => $['companion-take-a-bath'])}
            </Button>
            <Button variant="ghost" data-action={'rest'} id={'rest-action'}>
              {__companionText(($) => $['companion-take-a-break'])}
            </Button>
          </div>
        </div>
      </details>
      <div className={'recent-heading flex justify-between items-center'}>
        <h2>{__companionText(($) => $['companion-recent-interactions'])}</h2>
        <Button variant="ghost" id={'all-events'} className={'text-button'}>
          {__companionText(($) => $['companion-all-records'])}
        </Button>
      </div>
      <RecentEvents />
      <p
        className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground text-[10px]! text-foreground!'}
        id={'relationship-summary'}
      >
        {generic
          ? text(($) => $['panel-interactions-follow-this-character-s-profile-and-companionship-preferences'])
          : '示例角色线结局后 · 主角已毕业，示例角色见过主角母亲，两人已交往并开始同居。'}
      </p>
    </section>
  );
}
