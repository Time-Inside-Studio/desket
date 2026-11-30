import { graphText, useGraphText } from '../shared/graph-text';
import { NativeSelect } from '../shared/ui/native-select';
import { useEffect, useRef } from 'react';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { GraphDirectory, GraphHighlight, GraphTooltip } from './graph-directory';
import { GraphProfileFields, GraphRelationFields, GraphReview } from './graph-editors';
import { GraphDetailContent, GraphEvidenceContent } from './graph-details';
import { WindowOptions } from '../shared/window-options';
import { createGraphController } from './scripts/relationship-graph';

export type GraphRoute = { session: string; target?: { groupId: string; nodeId: string } };

let vendorLoad: Promise<Window['RelationshipGraphVendor']> | undefined;
function loadVendor() {
  if (window.RelationshipGraphVendor) return Promise.resolve(window.RelationshipGraphVendor);
  const platformScript = document.querySelector<HTMLScriptElement>('script[src$="/platform-ui.js"]')!;
  vendorLoad ??= new Promise<Window['RelationshipGraphVendor']>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('../relationship-graph/relationship-graph.js', platformScript.src).href;
    script.onload = () => resolve(window.RelationshipGraphVendor);
    script.onerror = () => {
      script.remove();
      vendorLoad = undefined;
      reject(new Error(graphText(($) => $['graph-relationship-graph-component-failed-to-load'])));
    };
    document.head.append(script);
  });
  return vendorLoad;
}

declare global {
  interface Window {
    RelationGraph?: ReturnType<typeof createGraphController>;
  }
}

export default function RelationshipGraph({ route }: { route: GraphRoute }) {
  const __graphText = useGraphText();
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    let active = true;
    let controller: ReturnType<typeof createGraphController> | undefined;
    void loadVendor()
      .catch(() => undefined)
      .then((vendor) => {
        if (!active || !root.current) return;
        controller = createGraphController(root.current, { session: route.session, target: route.target }, vendor);
        window.RelationGraph = controller;
      });
    return () => {
      active = false;
      if (window.RelationGraph === controller) delete window.RelationGraph;
      void controller?.dispose();
    };
  }, [route]);

  return (
    <section
      id="page-graph"
      className="relationship-graph grid gap-(--control-gap) [container-type:inline-size]"
      ref={root}
    >
      <div className="graph-actions flex flex-wrap justify-end gap-(--control-gap)">
        <Button variant="ghost" id={'edit-relation'}>
          {__graphText(($) => $['graph-edit-relationships'])}
        </Button>
        <Button variant="ghost" id={'review-profiles'} hidden>
          {__graphText(($) => $['graph-review-edits-label'])}
        </Button>
        <Button variant="ghost" id={'reload'}>
          {__graphText(($) => $['graph-refresh-data'])}
        </Button>
      </div>
      <div className="graph-workspace m-0 grid min-h-0 h-[max(600px,calc(100dvh_-_var(--workspace-header-height,_64px)_-_120px))] grid-cols-[174px_minmax(0,1fr)_282px] grid-rows-[minmax(0,1fr)] overflow-hidden rounded-(--radius) border border-border bg-card">
        <aside
          className="library flex min-h-0 flex-col border-r border-border bg-card px-4 py-6"
          aria-label={__graphText(($) => $['graph-categories-and-people'])}
        >
          <Label className="search-label mb-[7px] block text-[12px] text-muted-foreground" htmlFor={'group'}>
            {__graphText(($) => $['graph-work-category'])}
          </Label>
          <NativeSelect id={'group'}>
            <WindowOptions id="group" />
          </NativeSelect>
          <Label className="search-label mb-[7px] block text-[12px] text-muted-foreground" htmlFor={'search'}>
            {__graphText(($) => $['graph-find-a-person'])}
          </Label>
          <Input id={'search'} type={'search'} placeholder={__graphText(($) => $['graph-name-or-identity'])} />
          <div className="list-caption my-0 mt-[22px] mb-2 flex justify-between text-[11px] text-muted-foreground">
            {__graphText(($) => $['graph-people-in-the-archive'])}
            <span id={'list-count'}>{'0'}</span>
          </div>
          <GraphDirectory />
          <p className="library-note m-0 mt-[22px] text-[11px] leading-[1.8] text-muted-foreground" id={'coverage'} />
        </aside>
        <section
          className="map-column flex min-w-0 flex-col"
          aria-label={__graphText(($) => $['graph-character-relationship-graph'])}
        >
          <div className="mapbar flex min-h-[83px] flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-[19px]">
            <div>
              <span
                className={'eyebrow m-0 mb-[5px] text-[10px] tracking-[1.6px] text-muted-foreground uppercase'}
                id={'view-kind'}
              >
                {'CLASSIFICATION OVERVIEW'}
              </span>
              <h2 id={'view-title'}>{__graphText(($) => $['graph-loading-categories'])}</h2>
            </div>
            <div className="map-actions flex flex-wrap items-center gap-(--control-gap)">
              <Button variant="ghost" id={'back'} hidden>
                {__graphText(($) => $['graph-back-to-overview'])}
              </Button>
              <Button variant="ghost" id={'flat'} hidden>
                {__graphText(($) => $['graph-2d-view'])}
              </Button>
              <Button variant="ghost" id={'reset'}>
                {__graphText(($) => $['graph-reset-camera'])}
              </Button>
            </div>
          </div>
          <div className="relation-toolbar flex flex-wrap items-center gap-(--control-gap) border-b border-border bg-secondary px-(--panel-padding) py-2.5 text-[11px]">
            <Label htmlFor={'relation-filter'}>{__graphText(($) => $['graph-relationship-category'])}</Label>
            <NativeSelect id={'relation-filter'}>
              <option value={'all'}>{__graphText(($) => $['graph-all-relationships'])}</option>
              <option value={'family'}>{__graphText(($) => $['graph-family'])}</option>
              <option value={'work'}>{__graphText(($) => $['graph-work'])}</option>
              <option value={'story'}>{__graphText(($) => $['graph-story'])}</option>
              <option value={'social'}>{__graphText(($) => $['graph-hometown-old-acquaintances'])}</option>
              <option value={'local'}>{__graphText(($) => $['graph-local-edits'])}</option>
              <option value={'other'}>{__graphText(($) => $['graph-other'])}</option>
            </NativeSelect>
            <span className="relation-key ml-auto flex items-center gap-[7px] text-muted-foreground">
              <i className={'key-family'} />
              {__graphText(($) => $['graph-family'])}
              <i className={'key-work'} />
              {__graphText(($) => $['graph-work'])}
              <i className={'key-story'} />
              {__graphText(($) => $['graph-story'])}
              <i className={'key-social'} />
              {__graphText(($) => $['graph-old-acquaintances'])}
            </span>
          </div>
          <div id={'stage'} className="stage relative h-auto min-h-[300px] flex-1 overflow-hidden">
            <div
              id={'graph2d'}
              className="graph-layer absolute inset-0"
              role={'img'}
              aria-label={__graphText(
                ($) => $['graph-2d-overview-of-people-use-the-directory-buttons-to-view-details'],
              )}
            />
            <div
              id={'graph3d'}
              className="graph-layer absolute inset-0"
              role={'img'}
              aria-label={__graphText(
                ($) => $['graph-3d-neighborhood-of-relationships-use-the-directory-buttons-to-view-details'],
              )}
              hidden
            />
            <GraphHighlight />
            <div className="map-badge pointer-events-none absolute top-4 left-[18px] flex items-center gap-[7px] rounded-[5px] border border-border bg-card px-[9px] py-[6px] text-[11px]">
              <span className="dot size-[5px] rounded-full bg-card" />
              <span id={'map-count'}>{__graphText(($) => $['graph-0-nodes'])}</span>
            </div>
            <GraphTooltip />
            <div
              id={'engine-error'}
              className="engine-error pointer-events-none absolute top-[15%] right-[10%] left-[10%] z-[3] rounded-[8px] border border-destructive bg-(--destructive-soft) p-5 text-[12px] leading-[1.8]"
              role={'alert'}
              hidden
            />
            <div
              className="map-hint pointer-events-none absolute bottom-[45px] left-0 w-full text-center text-[11px] tracking-[0.3px] text-muted-foreground"
              id={'hint'}
            >
              {__graphText(($) => $['graph-select-a-person-to-view-nearby-relationships-in-3d'])}
            </div>
            <div className="legend pointer-events-none absolute right-[15px] bottom-4 left-[15px] flex flex-wrap justify-center gap-4 text-[11px] text-foreground">
              <span>
                <i className={'port'} />
                {__graphText(($) => $['graph-role-installed'])}
              </span>
              <span>
                <i className={'archive'} />
                {__graphText(($) => $['graph-archived-person'])}
              </span>
              <span>
                <i className={'background'} />
                {__graphText(($) => $['graph-background-experiences-world'])}
              </span>
            </div>
          </div>
          <div className="map-footer flex min-h-[52px] flex-wrap items-center justify-between gap-2 border-t border-border px-[18px] py-[14px] text-[12px] text-muted-foreground">
            <Label>
              <Input id={'spoilers'} type={'checkbox'} />
              {__graphText(($) => $['graph-show-spoilers'])}
            </Label>
            <Button variant="ghost" id={'relayout'}>
              {__graphText(($) => $['graph-rearrange-layout'])}
            </Button>
            <Button variant="ghost" id={'cancel-layout'} hidden>
              {__graphText(($) => $['graph-cancel-layout'])}
            </Button>
            <Button variant="ghost" id={'reset-view'}>
              {__graphText(($) => $['graph-reset-category-view'])}
            </Button>
            <Button variant="ghost" id={'save-view'}>
              {__graphText(($) => $['graph-save-view-retry'])}
            </Button>
            <Label>
              <Input id={'edge-labels'} type={'checkbox'} />
              {__graphText(($) => $['graph-relationship-labels'])}
            </Label>
          </div>
        </section>
        <ScrollArea
          className="details min-h-0 min-w-0 border-l border-border bg-card"
          viewport={{
            role: 'region',
            'aria-label': __graphText(($) => $['graph-people-relationships-and-source-details']),
            className: 'overscroll-contain',
          }}
        >
          <aside className="graph-details-content px-[22px] py-6">
            <GraphDetailContent />
            <section id={'evidence'} className="detail-section mt-6" hidden>
              <h2>{__graphText(($) => $['graph-sources'])}</h2>
              <GraphEvidenceContent />
            </section>
          </aside>
        </ScrollArea>
      </div>
      <footer className="bottom m-0 flex items-center justify-between gap-[18px] px-1">
        <span id={'status'} role={'status'} aria-live={'polite'}>
          {__graphText(($) => $['graph-loading'])}
        </span>
      </footer>
      <dialog id={'relation-editor'} aria-labelledby={'relation-title'}>
        <ScrollArea
          className="max-h-[calc(90dvh-2px)]"
          viewport={{ tabIndex: undefined, className: 'overscroll-contain p-6' }}
        >
          <form id={'relation-form'}>
            <header className="editor-header flex items-center justify-between gap-5">
              <h2 id={'relation-title'}>{__graphText(($) => $['graph-edit-relationship'])}</h2>
              <Button variant="ghost" type={'button'} id={'relation-cancel'}>
                {__graphText(($) => $['graph-cancel'])}
              </Button>
            </header>
            <p className="editor-note text-[12px] leading-[1.8] text-muted-foreground">
              {__graphText(
                ($) =>
                  $[
                    'graph-enter-each-person-s-attitude-separately-an-empty-field-does-not-imply-neutrality-save-or-cancel-field-changes-before-choosing-different-people-original-material-and-sources-remain-available-for-comparison'
                  ],
              )}
            </p>
            <div className="relation-pickers grid grid-cols-2 gap-4 text-[12px]">
              <Label>
                {__graphText(($) => $['graph-person-a'])}
                <NativeSelect id={'relation-a'}>
                  <WindowOptions id="relation-a" />
                </NativeSelect>
              </Label>
              <Label>
                {__graphText(($) => $['graph-person-b'])}
                <NativeSelect id={'relation-b'}>
                  <WindowOptions id="relation-b" />
                </NativeSelect>
              </Label>
            </div>
            <GraphRelationFields />
            <p
              id={'relation-error'}
              className="border border-destructive bg-(--destructive-soft) p-3 text-[12px] whitespace-pre-wrap"
              role={'alert'}
              hidden
            />
            <footer className="editor-actions sticky bottom-[-24px] z-[1] mt-5 flex flex-wrap items-center justify-end gap-(--control-gap) border-t border-border bg-background pt-4 pb-[18px]">
              <span id={'relation-dirty'} className="mr-auto text-[12px]">
                {__graphText(($) => $['graph-no-changes'])}
              </span>
              <Button variant="ghost" type={'button'} id={'relation-original'}>
                {__graphText(($) => $['graph-restore-original-remove-local-addition'])}
              </Button>
              <Button
                variant="ghost"
                type={'submit'}
                className="primary border-foreground bg-foreground px-[18px] py-[11px] text-[12px] whitespace-nowrap text-primary-foreground"
                id={'relation-save'}
              >
                {__graphText(($) => $['graph-save-relationship'])}
              </Button>
            </footer>
          </form>
        </ScrollArea>
      </dialog>
      <dialog id={'profile-editor'} aria-labelledby={'editor-title'}>
        <ScrollArea
          className="max-h-[calc(90dvh-2px)]"
          viewport={{ tabIndex: undefined, className: 'overscroll-contain p-6' }}
        >
          <form id={'profile-form'}>
            <header className="editor-header flex items-center justify-between gap-5">
              <div>
                <span className={'eyebrow m-0 mb-[5px] text-[10px] tracking-[1.6px] text-muted-foreground uppercase'}>
                  {'LOCAL CHARACTER PROFILE'}
                </span>
                <h2 id={'editor-title'}>{__graphText(($) => $['graph-edit-character-information'])}</h2>
              </div>
              <Button variant="ghost" id={'editor-cancel'} type={'button'}>
                {__graphText(($) => $['graph-cancel'])}
              </Button>
            </header>
            <p className="editor-note text-[12px] leading-[1.8] text-muted-foreground">
              {__graphText(
                ($) =>
                  $[
                    'graph-local-edits-are-used-only-in-the-relationship-graph-the-character-pack-s-original-text-remains-available-for-comparison-change-ai-dialogue-settings-in-character-settings'
                  ],
              )}
            </p>
            <GraphProfileFields />
            <p
              id={'editor-error'}
              className="border border-destructive bg-(--destructive-soft) p-3 text-[13px] leading-[1.8] whitespace-pre-wrap"
              role={'alert'}
              hidden
            />
            <footer className="editor-actions sticky bottom-[-24px] z-[1] mt-5 flex flex-wrap items-center justify-end gap-(--control-gap) border-t border-border bg-background pt-4 pb-[18px]">
              <span id={'editor-dirty'} className="mr-auto text-[12px] text-muted-foreground" role={'status'}>
                {__graphText(($) => $['graph-no-changes'])}
              </span>
              <Button variant="ghost" type={'button'} id={'editor-original'}>
                {__graphText(($) => $['graph-restore-pack-data'])}
              </Button>
              <Button
                variant="ghost"
                type={'submit'}
                id={'editor-save'}
                className="primary border-foreground bg-foreground px-[18px] py-[11px] text-[12px] whitespace-nowrap text-primary-foreground"
              >
                {__graphText(($) => $['graph-save-information'])}
              </Button>
            </footer>
          </form>
        </ScrollArea>
      </dialog>
      <dialog id={'profile-review'} aria-labelledby={'review-title'}>
        <ScrollArea
          className="max-h-[calc(90dvh-2px)]"
          viewport={{ tabIndex: undefined, className: 'overscroll-contain p-6' }}
        >
          <header className="editor-header flex items-center justify-between gap-5">
            <h2 id={'review-title'}>{__graphText(($) => $['graph-local-edits-awaiting-review'])}</h2>
            <Button variant="ghost" id={'review-close'}>
              {__graphText(($) => $['graph-close'])}
            </Button>
          </header>
          <p className="editor-note text-[12px] leading-[1.8] text-muted-foreground">
            {__graphText(
              ($) =>
                $[
                  'graph-when-an-identity-or-original-text-changes-old-revisions-remain-on-this-device-the-following-edits-have-not-been-applied-to-the-current-data-and-can-be-copied-clearing-removes-only-the-selected-person-s-or-pair-s-local-edits'
                ],
            )}
          </p>
          <GraphReview />
        </ScrollArea>
      </dialog>
      <dialog id={'draft-choice'} aria-labelledby={'choice-title'}>
        <ScrollArea
          className="max-h-[calc(90dvh-2px)]"
          viewport={{ tabIndex: undefined, className: 'overscroll-contain p-6' }}
        >
          <h2 id={'choice-title'} />
          <p id={'choice-text'} />
          <div className="editor-actions sticky bottom-[-24px] z-[1] mt-5 flex flex-wrap items-center justify-end gap-(--control-gap) border-t border-border bg-background pt-4 pb-[18px]">
            <Button variant="ghost" id={'choice-cancel'}>
              {__graphText(($) => $['graph-continue-editing'])}
            </Button>
            <Button variant="ghost" id={'choice-discard'}>
              {__graphText(($) => $['graph-discard-changes'])}
            </Button>
            <Button
              variant="ghost"
              id={'choice-save'}
              className="primary border-foreground bg-foreground px-[18px] py-[11px] text-[12px] whitespace-nowrap text-primary-foreground"
            >
              {__graphText(($) => $['graph-save-and-continue'])}
            </Button>
          </div>
        </ScrollArea>
      </dialog>
    </section>
  );
}
