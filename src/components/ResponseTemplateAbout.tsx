export default function ResponseTemplateAbout() {
  return <section className="response-about" aria-labelledby="response-about-title">
    <h3 id="response-about-title">What is a response template?</h3>
    <div className="about-copy">
      <p>Models mark thinking, tool calls, and answers in different ways. A <code>response_template</code> in the model’s <code>tokenizer_config.json</code> maps that raw text to the same message shape, so your app doesn’t need a parser per model.</p>
      <p>The format started in <a href="https://huggingface.co/docs/transformers/en/chat_response_parsing" target="_blank" rel="noreferrer">Python Transformers</a>.
        In <a href="https://github.com/huggingface/transformers.js/pull/1783" target="_blank" rel="noreferrer">Transformers.js 4.4</a>,
        the chat pipeline reads the same template and parses replies automatically for models that ship one.</p>
    </div>
  </section>;
}
