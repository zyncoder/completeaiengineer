# Retrieval-Augmented Generation
Give the model the right text at the right moment, and be able to prove where the answer came from.

## 41 Embeddings
~~ Imagine a giant map where words that mean similar things live close together. "Puppy" lives next to "dog", and "banana" lives far away near "mango". An embedding is a word's address on that map, written as numbers.
An embedding model turns text into a list of numbers, often several hundred to a few thousand, placed so that texts with similar meaning lie close together. "How do I get my money back?" lands near "Refund policy" with no words in common.

RAG has two phases. Offline, split documents into chunks, embed them and store the vectors. At question time, embed the question, find the nearest chunks, and give them to the model along with the question.

Embed documents and queries with the same model. Some models want a different prefix for each, so read the model card. Changing the model means embedding everything again.
!! Assuming embeddings handle everything. They are weak on exact strings such as error codes, part numbers and negation. That is why hybrid search exists ([[49]]).
>> Embed ten sentences on three topics. Print the similarity of every pair and see if the topics separate.
?? You switch to a better embedding model. What must you do?
- Only embed new documents with it
+ Embed all documents again
- Convert the old vectors by padding them
== Each model has its own space. Comparing vectors across models gives meaningless scores.
@@ The Illustrated Word2vec | Jay Alammar | https://jalammar.github.io/illustrated-word2vec/
@@ Embeddings: what they are and why they matter | Simon Willison | https://simonwillison.net/2023/Oct/23/embeddings/

## 42 Cosine similarity
~~ Two people point at the sky. If they point the same way, they probably mean the same star, even if one has longer arms. Cosine similarity checks whether two arrows point the same way and doesn't care how long they are.
Cosine similarity measures the angle between two vectors: 1 for the same direction, 0 for unrelated, -1 for opposite. Length is ignored. The dot product includes length. If vectors are normalised to length one, the two are equal, and Euclidean distance gives the same ranking.

Use the metric the model was trained for, and the same one in your index. Scores have no universal meaning: 0.8 can be excellent for one model and ordinary for another. Pick thresholds from your own labelled data.

```python
import numpy as np
def cosine(a, b):
    return a @ b / (np.linalg.norm(a) * np.linalg.norm(b))
```
!! Copying a "similarity above 0.75" rule from a blog post. Plot scores of good and bad matches from your data and choose from that.
>> Show with random vectors that after normalising, dot product and cosine give the same order.
?? All your vectors have length one. Which metric gives the best ranking?
- Cosine
- Dot product
+ They all rank the same, so use the fastest
== For unit vectors, cosine equals dot product, and Euclidean distance is a decreasing function of it.
@@ Cosine similarity | Wikipedia | https://en.wikipedia.org/wiki/Cosine_similarity
@@ Is cosine-similarity of embeddings really about similarity? | arXiv | https://arxiv.org/abs/2403.05440

## 43 Chunking
~~ You can't swallow a whole pizza, so you cut slices. Too small and you only get crust. Too big and it won't fit in your mouth. Chunking cuts long documents into slices that each make sense on their own.
Documents are too long and too mixed to embed whole. One vector for a 40-page manual is an average of everything. Chunks should be small enough to be about one thing and large enough to make sense alone.

Start by splitting on structure (headings, paragraphs), then by size: 200 to 500 tokens is a reasonable first try. A small overlap protects sentences on the boundary. Semantic chunking places splits where the topic shifts, at extra cost and with mixed gains.

Store the title and heading path with each chunk. "It lasts 12 months" is useless without "Warranty > Batteries".
!! Cutting every 1,000 characters. Tables lose their headers, and code loses its function signature.
>> Chunk one real document in two ways. Read twenty random chunks and ask whether each makes sense alone.
?? Answers are vague and the retrieved chunks each cover five topics. What do you try?
- A larger top-k
+ Smaller chunks split along headings
- A higher temperature
== Mixed chunks give blurry vectors. More of them adds more noise.
@@ Chunking strategies for LLM applications | Pinecone | https://www.pinecone.io/learn/chunking-strategies/
@@ Evaluating chunking strategies for retrieval | Chroma | https://research.trychroma.com/evaluating-chunking

## 44 Vector databases
~~ In a normal library you look up a title. In this one you say "I want something like this story" and it finds the closest matches on the shelf. A vector database finds things by how alike their meaning is.
A vector database stores vectors with ids and metadata, and quickly finds the nearest ones to a query. Comparing against all vectors is exact and fine up to perhaps a hundred thousand. Beyond that, an approximate index trades a little recall for a lot of speed.

Your choices are a library (FAISS), an extension to a database you already run (pgvector), or a dedicated service (Qdrant, Weaviate, Milvus, Pinecone). Compare filtering, hybrid search, updates and deletes, tenant isolation, backups and the cost of running it.

If you already have Postgres and a few million vectors, begin there.
!! Choosing by benchmark speed alone. The LLM call takes seconds. Whether search takes 5 or 15 ms rarely matters.
>> Search 50,000 random vectors with plain NumPy and time it. You may be surprised how far brute force goes.
?? What does an approximate index give up?
- The ability to delete
+ A guarantee of finding every true nearest neighbour
- Metadata
== Recall drops slightly below 100%. You can tune how much.
@@ What is a vector database? | Pinecone | https://www.pinecone.io/learn/vector-database/
@@ Nearest neighbor indexes for similarity search | Pinecone | https://www.pinecone.io/learn/series/faiss/vector-indexes/

## 45 pgvector
~~ You already have a good toy cupboard. Instead of buying a second one just for puzzles, you add a puzzle shelf. pgvector adds a "find similar things" shelf to Postgres, so everything stays in one place.
pgvector adds a `vector` type and distance operators to Postgres. Your vectors sit beside the rows they describe, so joins, transactions, backups and permissions already work.

The operators are `<=>` for cosine distance, `<->` for Euclidean and `<#>` for negative inner product. Distance is smaller for closer, so sort ascending. Similarity is `1 - distance` for cosine.

```sql
CREATE EXTENSION vector;
CREATE TABLE chunks (id bigserial PRIMARY KEY, tenant_id int,
                     body text, embedding vector(1024));
CREATE INDEX ON chunks USING hnsw (embedding vector_cosine_ops);
SELECT id, body FROM chunks
WHERE tenant_id = 7 ORDER BY embedding <=> $1 LIMIT 10;
```
!! Building the index for one operator and querying with another. Postgres ignores the index and scans the table. Check with `EXPLAIN`.
>> Start the pgvector Docker image, load 1,000 chunks and check that `EXPLAIN` mentions the HNSW index.
?? Your index uses `vector_cosine_ops`, your query uses `<->`. What happens?
- An error
+ The index is not used and the query scans
- Results are converted to cosine
== An index only serves the operator it was built for. `<->` needs `vector_l2_ops`.
@@ pgvector README | GitHub | https://github.com/pgvector/pgvector
@@ pgvector: embeddings and vector similarity | Supabase docs | https://supabase.com/docs/guides/database/extensions/pgvector

## 46 HNSW index
~~ To reach a friend's house, you take the motorway, then a main road, then small streets. HNSW searches like that: big jumps first, then smaller ones. It is very fast, though now and then it stops at the house next door.
HNSW is a graph in layers. The top layer has few nodes and long links, the bottom one has all nodes and short links. A search enters at the top, moves greedily to closer neighbours, drops a layer, and repeats. It is like taking a motorway, then a main road, then a street.

Three settings matter. `M` is the number of links per node (more memory, better recall). `ef_construction` is the effort when building. `ef_search` is the effort per query, and is the one to tune live: higher finds more and takes longer.

Compared with IVF, which sorts vectors into clusters, HNSW usually has better recall for its speed, uses more memory and builds more slowly.
!! Tuning speed without measuring recall. Compare with exact search on a sample of queries, or you will not notice what went missing.
>> For 100 queries, compute the overlap of the HNSW top 10 with the exact top 10 at three values of `ef_search`.
?? Recall is too low, and you do not want to rebuild. What do you change?
- `M`
- `ef_construction`
+ `ef_search`
== It applies at query time. The other two are fixed when the index is built.
@@ Hierarchical navigable small worlds | Pinecone | https://www.pinecone.io/learn/series/faiss/hnsw/
@@ Efficient and robust approximate nearest neighbor search using HNSW graphs | arXiv | https://arxiv.org/abs/1603.09320

## 47 Metadata filters
~~ If you want a red car from the toy box, you first ignore everything that isn't red. Metadata filters do that with labels such as date, language or owner, so the search only looks at things that could be right.
Store fields with each chunk: tenant, language, date, document type, permissions. Then combine meaning with exact conditions: "similar to the question, from this customer, published this year".

Pre-filtering applies the condition first, so results are complete. Post-filtering takes the nearest results and removes those that do not match, which can leave you with two results or none. With graph indexes, very selective filters are difficult, and engines handle them differently. Test yours.

An LLM can extract filters from the question ("last year's contracts"). Validate them against allowed values.
!! Post-filtering for tenant isolation. A forgotten filter leaks data. Enforce it in one place, or with row-level security ([[134]]).
>> Take a selective filter (1% of rows), ask for the top 10, and count how many you get.
?? You fetch the top 10, then filter by a rare category, and often get zero results. Why?
- The embeddings are wrong
+ The matching chunks were outside the top 10 before filtering
- Top-k is too large
== Filter first, or fetch many more candidates when that is not possible.
@@ The missing WHERE clause in vector search | Pinecone | https://www.pinecone.io/learn/vector-search-filtering/
@@ Vector query filters | Microsoft Learn | https://learn.microsoft.com/en-us/azure/search/vector-search-filters

## 48 BM25
~~ You look for "purple dinosaur" in a pile of stories. "The" is in every story, so it doesn't help. "Dinosaur" is rare, so stories with it go to the top. BM25 gives points for matching words, and rare words score most.
BM25 ranks documents by the words they share with the query. Rare words count more (inverse document frequency). Repeats help with diminishing returns. Long documents are adjusted so they do not win by size.

It needs no model or GPU, can explain its results, and is very hard to beat for exact terms: product codes, names, error messages, legal clauses. It fails on synonyms: "laptop" does not find "notebook".

```python
def bm25(tf, df, N, dl, avgdl, k1=1.5, b=0.75):
    idf = math.log(1 + (N - df + 0.5) / (df + 0.5))
    return idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * dl / avgdl))
```
!! Dropping BM25 because embeddings are newer. Always keep it as a baseline. Sometimes it wins.
>> Search your documents for an exact code such as `ERR_4012` using BM25 and embeddings. Compare the ranks.
?? Which query suits BM25 better than embeddings?
- "How can I feel less tired?"
+ "Error E1187 on model XR-20"
- "Something similar to this paragraph"
== Exact rare tokens get a very high weight in BM25. An embedding may blur them.
@@ Okapi BM25 | Wikipedia | https://en.wikipedia.org/wiki/Okapi_BM25
@@ Practical BM25: the algorithm and its variables | Elastic | https://www.elastic.co/blog/practical-bm25-part-2-the-bm25-algorithm-and-its-variables

## 49 Hybrid search
~~ One detective is brilliant at spotting exact words. Another is brilliant at guessing what you meant. Alone, each misses clues. Hybrid search asks both and puts their lists together, so what both of them liked comes first.
Hybrid search runs keyword and vector search together and merges the lists, so you find both exact terms and paraphrases.

Their scores are on different scales, so adding them directly is unreliable. Reciprocal Rank Fusion uses only the positions: each list gives a document `1 / (k + rank)`, with k usually 60, and you sum them. A document that does fairly well in both beats one that does well in a single list.

```python
def rrf(lists, k=60):
    score = defaultdict(float)
    for ranked in lists:
        for rank, doc in enumerate(ranked, 1):
            score[doc] += 1 / (k + rank)
    return sorted(score, key=score.get, reverse=True)
```
!! Adding raw BM25 and cosine scores. BM25 can be 18 while cosine is at most 1, so one side decides everything.
>> Compute RRF by hand: A is 1st and 5th, B is 2nd and 2nd. Which one wins?
?? Why does RRF use ranks and not scores?
- Ranks are more precise
+ Ranks are comparable between systems whose scores are not
- It avoids running two searches
== Position one means the same in both lists. A score of 12 does not.
@@ Hybrid search scoring with reciprocal rank fusion | Microsoft Learn | https://learn.microsoft.com/en-us/azure/search/hybrid-search-ranking
@@ Hybrid search overview | Microsoft Learn | https://learn.microsoft.com/en-us/azure/search/hybrid-search-overview

## 50 Reranking
~~ For the school team, you first pick twenty quick runners by eye. Then a coach watches each one carefully and chooses the best five. Reranking is the coach: slow and careful, so you only use it on a short list.
First-stage search embeds the question and chunk separately, which is fast but coarse. A reranker (cross-encoder) reads the question and one chunk together and gives a relevance score. That is far more precise, and too slow for the whole collection.

So use two stages: fetch 50 to 100 candidates cheaply, rerank them, and pass the best 5 to the model. This is often the biggest single quality gain in a RAG system, for roughly tens to a few hundred milliseconds.

It cannot recover what the first stage missed. Check recall at 100 before tuning anything else.
!! Fetching 5 candidates and reranking those 5. You change the order, and nothing new can appear.
>> Take 20 questions. Note where the right chunk ranks before and after reranking.
?? The correct chunk is not in the top 100 candidates. What will a reranker do?
- Find it in the index
+ Nothing useful, since it only sorts what it receives
- Lower the threshold
== Fix the first stage: chunking, hybrid search or query rewriting.
@@ Rerankers and two-stage retrieval | Pinecone | https://www.pinecone.io/learn/series/rag/rerankers/
@@ Training and finetuning reranker models | Hugging Face | https://huggingface.co/blog/train-reranker

## 51 Query rewriting
~~ You tell the librarian "that book, you know, the one with the thing?" A kind librarian turns it into a proper question first. Query rewriting does this for searches, swapping "it" and "that" for the real names.
Users write "and what about for students?" On its own that finds nothing. Before searching, have a small model turn it into a standalone question using the conversation: "What is the refund policy for student plans?"

Other useful transformations are expansion (add synonyms), multi-query (several phrasings, with results merged by RRF), decomposition (split a comparison into two searches) and step-back (ask a more general question first).

Each adds latency and can drift from what the user meant. Always search with the original too, and skip rewriting when the question already stands alone.
!! Rewriting in the prompt without logging it. When retrieval fails you need to see the query that was really sent.
>> Write five follow-up questions from a chat. Produce standalone versions and compare what each retrieves.
?? "How does plan A compare with plan B for storage?" retrieves only plan A. What helps?
- A higher temperature
+ Splitting it into one search per plan
- Removing "compare"
== One vector can sit nearer to one side. Two searches guarantee that both are represented.
@@ Query rewriting for retrieval-augmented large language models | arXiv | https://arxiv.org/abs/2305.14283
@@ RAG: information-retrieval phase | Microsoft Learn | https://learn.microsoft.com/en-us/azure/architecture/ai-ml/guide/rag/rag-information-retrieval

## 52 HyDE
~~ To find a photo of your lost dog, you might draw the dog first and look for pictures like the drawing. HyDE asks the AI to imagine an answer, then looks for real pages that look like it. The drawing gets thrown away. Only the real pages count.
A short question and a long answer look different, so their embeddings may be far apart. HyDE (Hypothetical Document Embeddings) asks a model to write a plausible answer, embeds that, and searches with it. The invented answer uses the vocabulary and form of real documents.

The facts in it may be wrong. That is acceptable, because it is only used for searching and then thrown away.

It helps for vague questions and for domains where the embedding model is weak. It helps less when the topic is unknown to the model, such as internal project names, and it adds a model call to each search.
!! Letting the hypothetical text reach the final prompt. The model would then cite an invention.
>> Pick five questions your system fails. Compare results for the question itself and for a HyDE passage.
?? The hypothetical answer includes a wrong number. Is this a problem?
- Yes, the user will see it
+ Usually not, since it only guides the search and is discarded
- Yes, the index becomes corrupted
== The final answer must be based on the retrieved documents alone.
@@ Precise zero-shot dense retrieval without relevance labels | arXiv | https://arxiv.org/abs/2212.10496
@@ Text embeddings by weakly-supervised contrastive pre-training | arXiv | https://arxiv.org/abs/2212.03533

## 53 Contextual retrieval
~~ If you rip a page from a book it might say "He won the race", and you wonder who. So before ripping, you write at the top "This is about Ravi, sports day". Contextual retrieval adds that little note to each piece.
A chunk such as "Revenue grew 3% over the previous quarter" is useless in search: which company, which quarter? Contextual retrieval, described by Anthropic in 2024, uses a model to write one or two sentences that situate each chunk in its document, and adds them before embedding and before BM25 indexing.

```text
[From Acme's Q2 2025 report, section on cloud services.]
Revenue grew 3% over the previous quarter.
```
It costs one model call per chunk when indexing. Prompt caching makes this affordable, since the full document is the shared prefix. Try the free version first: prepend the title and heading path.
!! Showing the generated context to the user as if it were in the source. Keep the original text apart for quotes and citations.
>> Take ten ambiguous chunks. Add one line of context to each and see if their search rank improves.
?? When does this extra model call happen?
- On each user question
+ Once per chunk, at indexing time
- When the answer is wrong
== Query time is not slower. You pay again only when the document changes.
@@ Contextual retrieval | Anthropic | https://www.anthropic.com/news/contextual-retrieval
@@ Contextual embeddings cookbook | Claude Cookbook | https://platform.claude.com/cookbook/capabilities-contextual-embeddings-guide

## 54 Parent-child chunks
~~ You find a jigsaw piece by its small, clear picture. But to understand it, you look at the whole corner of the puzzle. Search with small pieces because they are easy to match, then hand the AI the bigger part they came from.
Small chunks search precisely, large chunks give the model enough to answer. Parent-child retrieval uses both: embed small children, and when one matches, return the larger section it belongs to.

If several children of one parent match, return the parent once. A related idea, sentence-window retrieval, returns the matching sentence with its neighbours.

```python
hits = search_children(query, k=20)
parents = list(dict.fromkeys(h.parent_id for h in hits))[:4]
context = [load_parent(p) for p in parents]
```
!! Parents that are too big. Four parents of 5,000 tokens each fill the prompt with noise and cost money.
>> Index a document with 100-token children and 800-token parents. Compare the answers with plain 400-token chunks.
?? What is embedded, and what goes to the model?
- Parents are embedded, children are sent
+ Children are embedded, parents are sent
- Both are embedded and both are sent
== Small for matching, large for understanding.
@@ RAG: chunking phase | Microsoft Learn | https://learn.microsoft.com/en-us/azure/architecture/ai-ml/guide/rag/rag-chunking-phase
@@ RAPTOR: recursive abstractive processing for tree-organized retrieval | arXiv | https://arxiv.org/abs/2401.18059

## 55 Document parsing
~~ A PDF is like a photo of a page. You can see the table, but a computer may read it as one long jumble of words. Document parsing puts the headings, lists and tables back in order before the AI reads them.
RAG quality often fails before search starts. PDFs store characters at positions on a page. They do not store paragraphs or tables. Simple extraction mixes columns, drops table structure and repeats page headers in each chunk.

Choose by document: plain text extraction for simple digital PDFs, layout-aware tools (Docling, Unstructured, LlamaParse) for columns and tables, OCR for scans, a vision model for difficult pages. Convert to Markdown so that headings and tables survive for the chunker.

Keep the page number and position of each block. You need them for citations.
!! Never looking at the output. Open the extracted text of ten random pages before you tune anything downstream.
>> Extract a PDF page containing a table using two tools. Check whether each number is still under its heading.
?? Answers based on tables are wrong, while plain text works. Where do you look first?
- The LLM
+ The extracted text of those tables
- The vector index
== If the structure was lost in parsing, no later step can restore it.
@@ Supercharge your OCR pipelines with open models | Hugging Face | https://huggingface.co/blog/ocr-open-models
@@ Docling technical report | arXiv | https://arxiv.org/abs/2408.09869

## 56 Citations
~~ When you say "sharks are older than trees", your teacher asks "how do you know?" and you show the page. Citations make the AI show its page too. You still check the page really says it.
Citations let a person check an answer, and they let you check it automatically. Number each chunk in the prompt, ask the model to add the number after every claim, and map the numbers back to title, page and link.

Then verify. The number must exist in what you supplied. Better, ask for a short quote and check in code that it appears in the chunk. Remove or flag claims that fail.

```text
[1] (Refund policy, p. 3) Refunds are accepted within 30 days...
[2] (Student plans, p. 1) Student plans can be refunded within 14 days...

Answer: Student plans can be refunded within 14 days [2].
```
!! Asking for URLs from the model. It will produce plausible ones. Ask for the number and look up the link yourself.
>> Write a function that takes the answer and the chunks and lists citations that point to nothing.
?? What does a valid citation number prove?
- That the claim is correct
+ Only that the source was supplied; support must still be checked
- That the model read the entire document
== A real source can be cited for something it does not say. Quote matching or a judge catches that.
@@ Citations | Claude docs | https://platform.claude.com/docs/en/build-with-claude/citations
@@ Enabling large language models to generate text with citations | arXiv | https://arxiv.org/abs/2305.14627

## 57 GraphRAG
~~ Think of a detective's wall with photos joined by string. To answer "how does Asha know Ben?", you follow the string. GraphRAG turns documents into a wall like that, so the AI can follow links between people and things.
Ordinary RAG finds passages. It is weak on questions that link many documents ("which suppliers do these three projects share?") or that ask about the whole set ("what are the main themes?").

GraphRAG extracts entities and relations with a model and builds a graph. In Microsoft's version, related entities are grouped into communities, and each is summarised ahead of time. Local questions walk the graph around an entity. Global ones combine the community summaries.

Indexing is expensive, extraction makes errors, and updates are harder. Use it when your failures are clearly about connections. If the relations already sit in a database, query them with SQL.
!! Starting with a graph because it looks impressive. First collect 20 real questions that hybrid search with reranking cannot answer.
>> Extract entities and relations from three short articles by hand, and write one question that needs two hops.
?? Which question justifies GraphRAG?
- "What is the refund period?"
+ "What themes recur across 2,000 interview transcripts?"
- "What does error E1187 mean?"
== No single passage holds the answer to a question about the entire collection.
@@ From local to global: a GraphRAG approach | arXiv | https://arxiv.org/abs/2404.16130
@@ LightRAG: simple and fast retrieval-augmented generation | arXiv | https://arxiv.org/abs/2410.05779

## 58 Agentic RAG
~~ A simple helper looks in one book, once, and answers. A smart helper thinks "that's not enough", tries another book, and keeps looking until they are happy. Agentic RAG lets the AI choose where to look and when to stop.
In fixed RAG each question causes one search. In agentic RAG search is a tool, and the model decides whether to search, with which words, in which source, and whether the results are enough or it needs another round.

This suits multi-step questions: find the contract, read the supplier name, then look up that supplier's certificate. The price is more latency, more tokens and more variation between runs.

Set limits: a maximum number of searches, a token budget, and a clear way to answer "not found". A router that sends simple questions down the fixed path keeps most traffic fast.
!! Making everything agentic. If 90% of questions need one search, you slow all of them for the other 10%.
>> Write the tool descriptions for two sources (policy documents and an orders database) and test which one the model picks.
?? What is the central difference from fixed RAG?
- It uses a larger vector database
+ The model controls when and how to retrieve, and can repeat
- It needs no embeddings
== The control flow moves from your code to the model, so it needs limits and evals.
@@ Agentic retrieval-augmented generation: a survey | arXiv | https://arxiv.org/abs/2501.09136
@@ Agentic RAG: query reformulation and self-query | Hugging Face | https://huggingface.co/learn/cookbook/agent_rag

## 59 Corrective RAG (CRAG)
~~ Before baking, you sniff the milk. If it is fine, you use it. If it smells off, you get fresh milk. Corrective RAG sniffs the pages it found, and if they are no good, it looks somewhere else before answering.
Ordinary RAG trusts whatever search returns. Corrective RAG grades it first. An evaluator judges whether the results are relevant. If good, keep the useful parts and answer. If poor, take another route such as a rewritten query, a different source or web search. If unclear, combine both.

```python
docs = retrieve(q)
good = [d for d in docs if grade(q, d) == "relevant"]
if not good:
    good = retrieve(rewrite(q)) or web_search(q)
return answer(q, good) if good else "I could not find this."
```
The grader can be a small model or a reranker score with a threshold you calibrated. Self-RAG is a related idea where the model is trained to judge its own retrieval.
!! Falling back to web search without telling anyone. Trust levels differ, so mark the source and check whether your policy allows it.
>> Write a grading prompt that answers relevant or irrelevant. Compare it with your own judgement on 30 pairs.
?? What does the grading step prevent?
- Slow vector search
+ Answering confidently from irrelevant text
- Prompt caching
== Weak context is a major cause of wrong answers. Catching it opens a chance to recover or decline.
@@ Corrective retrieval augmented generation | arXiv | https://arxiv.org/abs/2401.15884
@@ Build a custom RAG agent | LangGraph docs | https://docs.langchain.com/oss/python/langgraph/agentic-rag

## 60 Multimodal RAG
~~ Some answers are in the picture, not the words, like a map or a chart. If you only read the words, you miss them. Multimodal RAG can find pictures as well as text, and the AI looks at both.
Much knowledge sits in diagrams, charts and scanned tables. There are three ways to include it.

Describe each image with a vision model and index the text, which is simple and works with everything you have. Use a multimodal embedding model that places text and images in one space. Or treat each page as an image and retrieve with a vision model such as ColPali, which avoids parsing and uses more storage.

In each case, keep a link to the original image and give that image to the answering model. A description loses details that the question may be about.
!! Indexing decorative images. Logos and stock photos create noise. Filter by size and by whether they carry information.
>> Take five charts. Write a description for each and three questions. See which ones the description alone can answer.
?? You index image descriptions. What should the answering model receive?
- The description only
+ The original image, with the description
- The embedding vector
== The description gets you to the image. The details are in the image itself.
@@ ColPali: efficient document retrieval with vision language models | arXiv | https://arxiv.org/abs/2407.01449
@@ Multimodal RAG with document retrieval and vision language models | Hugging Face | https://huggingface.co/learn/cookbook/multimodal_rag_using_document_retrieval_and_vlms

# Capstone: Cited answers over your own notes
Build a question-answering tool over a folder of documents, with hybrid search, numbered citations and an honest "not found". The source roadmap has no capstone for this module, so this one was added. Module 5 evaluates it.
- [ ] Documents are split along headings, and each chunk keeps its title
- [ ] BM25 and vector results are merged with RRF
- [ ] Every sentence in the answer carries a citation that exists
- [ ] A question outside the documents gets "not found"
- [ ] The tool prints which chunks it used and their scores
- [ ] Next step: swap the toy vectors for a real embedding model and add a reranker
file: capstones/rag.py
