Component({
  properties: {
    text: { type: String, value: '还没有记录' },
    action: { type: String, value: '' },
    icon: { type: String, value: '/assets/icons/receipt-text.svg' },
  },
  methods: { act() { this.triggerEvent('action') } },
})
