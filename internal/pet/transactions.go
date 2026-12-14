package pet

import "fmt"

type appearanceTransaction struct {
	SessionID string
	Epoch     int
	Revision  int
	EventID   string
	Token     string
}

type appearancePreparation struct {
	Transaction appearanceTransaction
	Frame       Frame
}

func validateTransaction(tx appearanceTransaction) error {
	if tx.SessionID == "" || len(tx.SessionID) > 128 || tx.EventID == "" || len(tx.EventID) > 128 ||
		tx.Token == "" || len(tx.Token) > 128 || tx.Epoch < 0 || tx.Revision < 0 {
		return fmt.Errorf("invalid native pet appearance transaction")
	}
	return nil
}

// prepareAppearance runs on the render worker. It validates and composites
// the target without changing the visible frame.
func (p *Window) prepareAppearance(prepared map[string]appearanceTransaction, request appearancePreparation, current Frame, hasCurrent bool) error {
	tx := request.Transaction
	if old, exists := prepared[tx.Token]; exists {
		if old != tx {
			return fmt.Errorf("appearance preparation token changed")
		}
		return nil
	}
	if len(prepared) >= 128 {
		return fmt.Errorf("too many appearance preparations")
	}
	if hasCurrent && (request.Frame.AssetRevision != current.AssetRevision || !current.AllowRestricted && request.Frame.AllowRestricted) {
		return fmt.Errorf("appearance preparation is stale")
	}
	if len(request.Frame.Layers) == 0 {
		return fmt.Errorf("appearance preparation has no visible layers")
	}
	if _, err := p.renderer.render(request.Frame); err != nil {
		return err
	}
	prepared[tx.Token] = tx
	return nil
}

func presentAppearance(prepared map[string]appearanceTransaction, request appearancePreparation, current Frame, hasCurrent, activate bool) error {
	tx := request.Transaction
	if prepared[tx.Token] != tx || hasCurrent && (request.Frame.AssetRevision != current.AssetRevision || !activate && !current.AllowRestricted && request.Frame.AllowRestricted) {
		return fmt.Errorf("appearance presentation is stale")
	}
	return nil
}
