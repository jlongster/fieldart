export class SerialQueue {
  private tail = Promise.resolve()

  run<Value>(operation: () => Promise<Value>) {
    let result = this.tail.then(operation)
    this.tail = result.then(() => {}, () => {})
    return result
  }
}
