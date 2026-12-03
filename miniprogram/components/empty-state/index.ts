Component({ properties: { text: { type: String, value: '还没有记录' }, action: { type: String, value: '' } }, methods: { act() { this.triggerEvent('action') } } })
