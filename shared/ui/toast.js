import * as hotToastModule from 'react-hot-toast';

const rawToast = hotToastModule.toast || hotToastModule.default?.toast || hotToastModule.default || hotToastModule;

export const toast = Object.assign(
  (msg, opts) => {
    if (typeof rawToast === 'function') return rawToast(msg, opts);
    if (typeof rawToast?.default === 'function') return rawToast.default(msg, opts);
    console.log(msg);
  },
  {
    success: (msg, opts) => {
      if (typeof rawToast?.success === 'function') return rawToast.success(msg, opts);
      if (typeof rawToast?.default?.success === 'function') return rawToast.default.success(msg, opts);
      if (typeof rawToast === 'function') return rawToast(msg, opts);
      console.log(msg);
    },
    error: (msg, opts) => {
      if (typeof rawToast?.error === 'function') return rawToast.error(msg, opts);
      if (typeof rawToast?.default?.error === 'function') return rawToast.default.error(msg, opts);
      if (typeof rawToast === 'function') return rawToast(msg, opts);
      console.error(msg);
    },
    loading: (msg, opts) => {
      if (typeof rawToast?.loading === 'function') return rawToast.loading(msg, opts);
      if (typeof rawToast?.default?.loading === 'function') return rawToast.default.loading(msg, opts);
      if (typeof rawToast === 'function') return rawToast(msg, opts);
      console.log(msg);
    },
    dismiss: (id) => {
      if (typeof rawToast?.dismiss === 'function') return rawToast.dismiss(id);
      if (typeof rawToast?.default?.dismiss === 'function') return rawToast.default.dismiss(id);
    }
  }
);

export default toast;
