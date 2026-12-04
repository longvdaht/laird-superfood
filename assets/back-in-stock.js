import { DialogComponent } from '@theme/dialog';
import { ThemeEvents } from '@theme/events';

/**
 * Klaviyo back in stock: a "Notify me" button that takes the place of the buy buttons while the
 * selected variant is sold out, and a dialog that subscribes an email to that variant through Klaviyo's
 * client API. Klaviyo sends the email from its "Back in stock" flow once the variant restocks.
 *
 * The variant changes without this element being re-rendered (the product form only morphs a
 * few of its own nodes), so it follows `variant:selected` / `variant:update` itself, like
 * `product-form-component`: the button is disabled while the new variant loads, as Add to cart is.
 *
 * @extends {DialogComponent}
 */
class BackInStockComponent extends DialogComponent {
  requiredRefs = ['dialog', 'form', 'email', 'submitButton', 'status'];

  /** Klaviyo API revision the request body below is written for. */
  static API_REVISION = '2026-10-15';

  #abortController = new AbortController();

  connectedCallback() {
    super.connectedCallback();

    const target = this.closest('.shopify-section, dialog, product-card');
    const { signal } = this.#abortController;
    target?.addEventListener(ThemeEvents.variantUpdate, this.#onVariantUpdate, { signal });
    target?.addEventListener(ThemeEvents.variantSelected, this.#onVariantSelected, { signal });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.#abortController.abort();
  }

  showDialog() {
    this.#resetForm();
    // The email field has `autofocus`, so showModal() moves focus to it.
    super.showDialog();
  }

  /**
   * @param {SubmitEvent} event
   */
  handleSubmit = async (event) => {
    event.preventDefault();

    const { form, email, submitButton } = this.refs;
    if (!form.reportValidity()) return;

    const variantId = this.dataset.variantId;
    const companyId = this.dataset.companyId;
    if (!variantId || !companyId) {
      this.#setStatus('error', this.dataset.errorText);
      return;
    }

    submitButton.disabled = true;
    submitButton.setAttribute('aria-busy', 'true');
    this.#setStatus('', '');

    try {
      const response = await fetch(
        `https://a.klaviyo.com/client/back-in-stock-subscriptions/?company_id=${encodeURIComponent(companyId)}`,
        {
          method: 'POST',
          headers: {
            accept: 'application/vnd.api+json',
            'content-type': 'application/vnd.api+json',
            revision: BackInStockComponent.API_REVISION,
          },
          body: JSON.stringify({
            data: {
              type: 'back-in-stock-subscription',
              attributes: {
                profile: { data: { type: 'profile', attributes: { email: email.value.trim() } } },
                channels: ['EMAIL'],
              },
              relationships: {
                variant: { data: { type: 'catalog-variant', id: `$shopify:::$default:::${variantId}` } },
              },
            },
          }),
        }
      );

      if (!response.ok) throw new Error(await this.#errorDetail(response));

      // Only the heading and the confirmation stay: the "enter your email" prompt no longer applies.
      form.hidden = true;
      if (this.refs.description) this.refs.description.hidden = true;
      this.#setStatus('success', this.dataset.successText);
    } catch (error) {
      console.error('[back-in-stock]', error);
      this.#setStatus('error', this.dataset.errorText);
    } finally {
      submitButton.disabled = false;
      submitButton.removeAttribute('aria-busy');
    }
  };

  /**
   * @param {import('@theme/events').VariantUpdateEvent} event
   */
  #onVariantUpdate = (event) => {
    // Re-enable first, so an update for another product in the section can't leave it disabled.
    if (this.refs.trigger) this.refs.trigger.disabled = false;

    if (event.detail.data.newProduct) {
      this.dataset.productId = event.detail.data.newProduct.id;
    } else if (event.detail.data.productId !== this.dataset.productId) {
      return;
    }

    const variant = event.detail.resource;
    this.dataset.variantId = variant?.id ? String(variant.id) : '';
    // An unavailable combination (no variant) has nothing to restock.
    this.hidden = !variant || variant.available !== false;

    if (this.hidden && this.refs.dialog.open) this.closeDialog();
  };

  /** A new variant was picked and is loading: wait for `variant:update` before allowing a sign-up. */
  #onVariantSelected = () => {
    if (this.refs.trigger) this.refs.trigger.disabled = true;
  };

  #resetForm() {
    const { form, description } = this.refs;
    form.hidden = false;
    if (description) description.hidden = false;
    form.reset();
    this.#setStatus('', '');
  }

  /**
   * @param {'' | 'success' | 'error'} state
   * @param {string | undefined} message
   */
  #setStatus(state, message) {
    const { status } = this.refs;
    status.dataset.state = state;
    status.textContent = message ?? '';
    status.hidden = !message;
  }

  /**
   * @param {Response} response
   * @returns {Promise<string>}
   */
  async #errorDetail(response) {
    try {
      const body = await response.json();
      const error = body?.errors?.[0];
      return `${response.status} ${error?.code ?? ''} ${error?.detail ?? ''}`.trim();
    } catch {
      return String(response.status);
    }
  }
}

if (!customElements.get('back-in-stock-component')) {
  customElements.define('back-in-stock-component', BackInStockComponent);
}
